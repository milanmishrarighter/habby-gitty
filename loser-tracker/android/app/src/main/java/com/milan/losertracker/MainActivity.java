package com.milan.losertracker;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own native plugin (food reminders) has to be registered before the bridge starts.
        registerPlugin(RemindersPlugin.class);
        super.onCreate(savedInstanceState);
        // Lets a voice note started from the widget begin without a tap first.
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}
