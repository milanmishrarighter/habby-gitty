package com.milan.losertracker;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/**
 * Opened by the camera widget: hands straight over to the phone's camera,
 * then saves the shot for today without opening the app.
 *
 * Saved photos go to files/photos/ as a .jpg (scaled to at most 1600 px and
 * turned upright) plus a .json with the date. The app moves them into the
 * day's photos the next time it opens.
 */
public class CaptureActivity extends Activity {
    private static final int TAKE_PHOTO = 52;
    private static final int MAX_SIDE = 1600;
    private static final String STATE_SHOT = "shot";

    private File shot; // full-size camera output, in the cache

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null && savedInstanceState.getString(STATE_SHOT) != null) {
            // The camera is already open; Android recreated us behind it.
            shot = new File(savedInstanceState.getString(STATE_SHOT));
            return;
        }
        shot = new File(getCacheDir(), "widget-shot-" + System.currentTimeMillis() + ".jpg");
        Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", shot);
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(camera, TAKE_PHOTO);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No camera app found", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (shot != null) out.putString(STATE_SHOT, shot.getAbsolutePath());
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != TAKE_PHOTO) return;
        if (resultCode == RESULT_OK && shot != null && shot.length() > 0) {
            try {
                save();
                Toast.makeText(getApplicationContext(), "Photo saved", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(getApplicationContext(), "Couldn't save the photo", Toast.LENGTH_LONG).show();
            }
        }
        if (shot != null) shot.delete();
        finish();
    }

    private void save() throws Exception {
        // Decode at a reduced size straight away, so big camera files don't run out of memory.
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(shot.getAbsolutePath(), bounds);
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_SIDE) sample *= 2;
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = sample;
        Bitmap bitmap = BitmapFactory.decodeFile(shot.getAbsolutePath(), options);
        if (bitmap == null) throw new IllegalStateException("Unreadable photo");

        Matrix matrix = new Matrix();
        float scale = Math.min(1f, MAX_SIDE / (float) Math.max(bitmap.getWidth(), bitmap.getHeight()));
        matrix.postScale(scale, scale);
        int orientation = new ExifInterface(shot.getAbsolutePath())
            .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        if (orientation == ExifInterface.ORIENTATION_ROTATE_90) matrix.postRotate(90);
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) matrix.postRotate(180);
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) matrix.postRotate(270);
        Bitmap upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.getWidth(), bitmap.getHeight(), matrix, true);

        File dir = new File(getFilesDir(), "photos");
        if (!dir.exists()) dir.mkdirs();
        String id = UUID.randomUUID().toString();
        File jpg = new File(dir, id + ".jpg");
        try (FileOutputStream out = new FileOutputStream(jpg)) {
            upright.compress(Bitmap.CompressFormat.JPEG, 78, out);
        }

        String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        String json = "{\"id\":\"" + id + "\",\"date\":\"" + date + "\",\"createdAt\":\"" + iso.format(new Date())
            + "\",\"file\":\"" + jpg.getName() + "\"}";
        // Written last, so the app never picks up a half-written photo.
        try (FileOutputStream out = new FileOutputStream(new File(dir, id + ".json"))) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
        }
    }
}
