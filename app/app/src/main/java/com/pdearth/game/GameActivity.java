package com.pdearth.game;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;

import org.libsdl.app.SDLActivity;

/** The game itself: SDL's activity, which runs the engine in libmain.so. */
public class GameActivity extends SDLActivity {
    static final String EXTRA_ARGS = "args";

    static volatile boolean running;

    private WifiManager.MulticastLock broadcasts;
    private WifiManager.WifiLock lowLatency;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        running = true;

        WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wifi == null) {
            return;
        }

        // Many devices drop broadcasts without this, and the LAN finder's question is one
        broadcasts = wifi.createMulticastLock("pdearth-lan");
        broadcasts.setReferenceCounted(false);
        broadcasts.acquire();

        // Wi-Fi power saving holds packets back for tens of milliseconds at a time
        lowLatency = wifi.createWifiLock(Build.VERSION.SDK_INT >= 29
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY : WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pdearth-lan");
        lowLatency.setReferenceCounted(false);
        lowLatency.acquire();
    }

    @Override
    protected void onDestroy() {
        running = false;
        if (broadcasts != null) {
            broadcasts.release();
        }
        if (lowLatency != null) {
            lowLatency.release();
        }
        super.onDestroy();
    }

    @Override
    protected String[] getArguments() {
        String extra = getIntent().getStringExtra(EXTRA_ARGS);
        String args = "--log" + (extra == null ? "" : " " + extra.trim());
        return args.split("\\s+");
    }
}
