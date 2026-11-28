package com.milan.losertracker;

import android.Manifest;
import android.content.pm.PackageManager;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.animation.AlphaAnimation;
import android.view.animation.Animation;
import android.widget.TextView;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/**
 * Opened by the home-screen widget: records a voice note straight away in a
 * small panel over whatever is on screen, without opening the app. Save keeps
 * it for today; Delete throws it away.
 *
 * Saved notes are written to files/voice-notes/ as an .m4a plus a .json with
 * its date, length and waveform. The app moves them into its own list the
 * next time it opens.
 */
public class RecordActivity extends AppCompatActivity {
    private static final int MIC_REQUEST = 41;
    private static final long SAMPLE_MS = 60;

    private MediaRecorder recorder;
    private File audioFile;
    private String id;
    private long startedAt;
    private boolean finished;
    private final List<Float> peaks = new ArrayList<>();
    private final Handler handler = new Handler(Looper.getMainLooper());

    private WaveformView waveform;
    private TextView timer;

    private final Runnable sampler = new Runnable() {
        @Override
        public void run() {
            if (recorder == null) return;
            // Square root lifts quiet speech so the bars move visibly.
            float level = (float) Math.min(1.0, Math.sqrt(recorder.getMaxAmplitude() / 32767.0) * 1.15);
            peaks.add(level);
            waveform.push(level);
            long seconds = (System.currentTimeMillis() - startedAt) / 1000;
            timer.setText(String.format(Locale.US, "%d:%02d", seconds / 60, seconds % 60));
            handler.postDelayed(this, SAMPLE_MS);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_record);
        getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        getWindow().setGravity(Gravity.BOTTOM);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setFinishOnTouchOutside(false);

        waveform = findViewById(R.id.record_waveform);
        timer = findViewById(R.id.record_timer);

        AlphaAnimation blink = new AlphaAnimation(1f, 0.25f);
        blink.setDuration(700);
        blink.setRepeatMode(Animation.REVERSE);
        blink.setRepeatCount(Animation.INFINITE);
        findViewById(R.id.record_dot).startAnimation(blink);

        findViewById(R.id.record_save).setOnClickListener(v -> finishRecording(true));
        findViewById(R.id.record_delete).setOnClickListener(v -> finishRecording(false));

        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            startRecording();
        } else {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC_REQUEST);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != MIC_REQUEST) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            startRecording();
        } else {
            Toast.makeText(this, "Allow microphone access to record voice notes", Toast.LENGTH_LONG).show();
            finished = true;
            finish();
        }
    }

    private File notesDir() {
        File dir = new File(getFilesDir(), "voice-notes");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private void startRecording() {
        id = UUID.randomUUID().toString();
        audioFile = new File(notesDir(), id + ".m4a");
        try {
            recorder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? new MediaRecorder(this) : new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioEncodingBitRate(64000);
            recorder.setAudioSamplingRate(44100);
            recorder.setOutputFile(audioFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();
            startedAt = System.currentTimeMillis();
            handler.post(sampler);
        } catch (Exception e) {
            Toast.makeText(this, "Couldn't start recording", Toast.LENGTH_LONG).show();
            releaseRecorder();
            audioFile.delete();
            finished = true;
            finish();
        }
    }

    private long stopRecorder() {
        handler.removeCallbacks(sampler);
        long duration = System.currentTimeMillis() - startedAt;
        if (recorder != null) {
            try { recorder.stop(); } catch (RuntimeException ignored) { duration = 0; } // Stopped too soon: no audio.
        }
        releaseRecorder();
        return duration;
    }

    private void releaseRecorder() {
        if (recorder != null) {
            recorder.release();
            recorder = null;
        }
    }

    private void finishRecording(boolean save) {
        if (finished) return;
        finished = true;
        long duration = stopRecorder();
        if (save && duration > 0 && audioFile.length() > 0) {
            try {
                writeMetadata(duration);
                Toast.makeText(getApplicationContext(), "Voice note saved", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                audioFile.delete();
                Toast.makeText(getApplicationContext(), "Couldn't save the voice note", Toast.LENGTH_LONG).show();
            }
        } else {
            if (audioFile != null) audioFile.delete();
            Toast.makeText(getApplicationContext(), save ? "Too short to save" : "Recording deleted", Toast.LENGTH_SHORT).show();
        }
        finish();
    }

    private void writeMetadata(long duration) throws Exception {
        String date = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        SimpleDateFormat isoFormat = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        isoFormat.setTimeZone(TimeZone.getTimeZone("UTC"));
        StringBuilder peakJson = new StringBuilder();
        for (int i = 0; i < peaks.size(); i++) {
            if (i > 0) peakJson.append(',');
            peakJson.append(String.format(Locale.US, "%.3f", peaks.get(i)));
        }
        String json = "{\"id\":\"" + id + "\",\"date\":\"" + date + "\",\"createdAt\":\"" + isoFormat.format(new Date())
            + "\",\"durationMs\":" + duration + ",\"mimeType\":\"audio/mp4\",\"file\":\"" + audioFile.getName()
            + "\",\"peaks\":[" + peakJson + "]}";
        // Written last, so the app never picks up a note whose audio isn't finished.
        try (FileOutputStream out = new FileOutputStream(new File(notesDir(), id + ".json"))) {
            out.write(json.getBytes(StandardCharsets.UTF_8));
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        // Left without choosing (home button, a call): keep the note rather than lose it.
        if (!finished && recorder != null) finishRecording(true);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(sampler);
        releaseRecorder();
        super.onDestroy();
    }
}
