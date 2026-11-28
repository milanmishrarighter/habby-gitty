package com.milan.losertracker;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.util.AttributeSet;
import android.view.View;
import java.util.ArrayList;
import java.util.List;

/** Live scrolling waveform: one rounded bar per sample, newest on the right. */
public class WaveformView extends View {
    private static final int BARS = 44;
    private final List<Float> levels = new ArrayList<>();
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bar = new RectF();

    public WaveformView(Context context, AttributeSet attrs) {
        super(context, attrs);
        paint.setColor(0xFFFF7A6B);
        for (int i = 0; i < BARS; i++) levels.add(0f);
    }

    public void push(float level) {
        levels.add(level);
        while (levels.size() > BARS) levels.remove(0);
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float gap = getWidth() / (float) BARS;
        float width = gap * 0.55f;
        float mid = getHeight() / 2f;
        float minHeight = width;
        for (int i = 0; i < levels.size(); i++) {
            float half = Math.max(minHeight, levels.get(i) * getHeight()) / 2f;
            float left = i * gap + (gap - width) / 2f;
            bar.set(left, mid - half, left + width, mid + half);
            canvas.drawRoundRect(bar, width / 2f, width / 2f, paint);
        }
    }
}
