package com.pdearth.game;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.IOException;
import java.io.InputStream;

/** First screen: asks for the player's ROM if there is none yet, unpacks the maps, offers Play and Add maps. */
public class LauncherActivity extends Activity {
    private static final int PICK_ROM = 1;
    private static final int WAIT_SECONDS = 5;
    private static final String INTRO =
            "This app contains no game data. Choose your own Perfect Dark ROM to play.\n\n"
            + "It has to be the US version, Rev 1 (V1.1), as a .z64, .n64 or .v64 file. "
            + "It is copied into the app's private storage and never leaves your device.\n\n"
            + "You need a game controller or a keyboard and mouse: there are no touch controls yet.";

    private TextView text;
    private Button button;
    private Button maps;
    private Button credits;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private int left = -1; // seconds until the game starts by itself; -1 when not counting
    private ProgressBar progress;
    private boolean busy;
    private boolean front;
    private boolean waited; // it counts down once, not again on the way back from the maps

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        int pad = Math.round(32 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(pad * 2, pad, pad * 2, pad);

        TextView title = new TextView(this);
        title.setText(R.string.app_name);
        title.setTextSize(30);
        box.addView(title);

        text = new TextView(this);
        text.setTextSize(16);
        text.setPadding(0, pad / 2, 0, pad / 2);
        box.addView(text);

        button = new Button(this);
        button.setText("Choose ROM");
        button.setOnClickListener(v -> pickRom());
        box.addView(button);

        maps = new Button(this);
        maps.setText(R.string.add_maps);
        maps.setOnClickListener(v -> {
            stopClock();
            startActivity(new Intent(this, MapsActivity.class));
        });
        box.addView(maps);

        credits = new Button(this);
        credits.setText("Credits");
        credits.setOnClickListener(v -> {
            stopClock();
            startActivity(new Intent(this, CreditsActivity.class));
        });
        box.addView(credits);

        progress = new ProgressBar(this);
        box.addView(progress);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true); // clear of the status and navigation bars
        scroll.setFillViewport(true);
        scroll.addView(box);
        setContentView(scroll);

        if (RomImport.isInstalled(getFilesDir())) {
            start();
        } else {
            ask(INTRO);
        }
    }

    private void ask(String message) {
        busy = false;
        text.setText(message);
        button.setText("Choose ROM");
        button.setOnClickListener(v -> pickRom());
        button.setVisibility(View.VISIBLE);
        maps.setVisibility(View.GONE);
        credits.setVisibility(View.VISIBLE);
        progress.setVisibility(View.GONE);
        button.requestFocus();
    }

    private void work(String message) {
        busy = true;
        text.setText(message);
        button.setVisibility(View.GONE);
        maps.setVisibility(View.GONE);
        credits.setVisibility(View.GONE);
        progress.setVisibility(View.VISIBLE);
    }

    private void pickRom() {
        // ROMs have no MIME type of their own, so anything may be picked and the contents are checked
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");

        try {
            startActivityForResult(i, PICK_ROM);
        } catch (android.content.ActivityNotFoundException e) {
            ask("This device has no file picker to choose a ROM with.");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);

        if (request != PICK_ROM || result != RESULT_OK || data == null || data.getData() == null || busy) {
            return;
        }

        Uri uri = data.getData();
        work("Checking the ROM…");

        new Thread(() -> {
            String problem = null;

            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) {
                    throw new IOException("no such file");
                }
                RomImport.install(in, getFilesDir());
            } catch (RomImport.BadRom e) {
                problem = e.getMessage();
            } catch (IOException | SecurityException e) {
                Log.w("pd", "ROM import", e);
                problem = "Could not read that file: " + e.getMessage();
            }

            final String message = problem;
            runOnUiThread(() -> {
                if (message == null) {
                    start();
                } else {
                    ask(message);
                }
            });
        }).start();
    }

    private void start() {
        work("Getting the maps ready…");

        new Thread(() -> {
            try {
                long began = System.currentTimeMillis();
                MapInstall.run(this, percent -> runOnUiThread(() ->
                        text.setText("Getting the maps ready… " + percent + "%\n\nThis happens once after each install.")));
                Log.i("pd", "maps ready in " + (System.currentTimeMillis() - began) + " ms");
            } catch (IOException e) {
                Log.e("pd", "map install", e);
                runOnUiThread(() -> {
                    text.setText("Could not unpack the maps: " + e.getMessage() + "\n\nIs the device out of space?");
                    progress.setVisibility(View.GONE);
                });
                return;
            }

            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                // straight in for a test run, or back to a game that is still open
                if (GameActivity.running || (BuildConfig.DEBUG && getIntent().hasExtra(GameActivity.EXTRA_ARGS))) {
                    play();
                } else {
                    ready();
                }
            });
        }).start();
    }

    /** Everything is in place: Play, Add maps, or wait a moment and it plays by itself. */
    private void ready() {
        busy = false;
        progress.setVisibility(View.GONE);
        button.setText("Play");
        button.setOnClickListener(v -> play());
        button.setVisibility(View.VISIBLE);
        maps.setVisibility(View.VISIBLE);
        credits.setVisibility(View.VISIBLE);
        button.requestFocus();
        text.setText(MapStore.count(this) + " maps ready.");
        if (front && !waited) {
            left = WAIT_SECONDS;
            tick();
        }
        waited = true;
    }

    private void tick() {
        if (left == 0) {
            play();
            return;
        }
        text.setText(MapStore.count(this) + " maps ready. Starting in " + left + "…");
        left--;
        clock.postDelayed(this::tick, 1000);
    }

    private void stopClock() {
        clock.removeCallbacksAndMessages(null);
        if (left >= 0) {
            left = -1;
            text.setText(MapStore.count(this) + " maps ready.");
        }
    }

    // a key, a stick or a touch means the player is choosing
    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        stopClock();
    }

    @Override
    protected void onResume() {
        super.onResume();
        front = true;
    }

    @Override
    protected void onPause() {
        super.onPause();
        front = false;
        stopClock();
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (!busy && maps.getVisibility() == View.VISIBLE) {
            start(); // back from the maps: one that was removed may have stood in for one of the app's own
        }
    }

    private void play() {
        stopClock();
        Intent i = new Intent(this, GameActivity.class);
        if (BuildConfig.DEBUG) {
            // engine options for testing: am start ... --es args "--boot-stage 0x53"
            i.putExtra(GameActivity.EXTRA_ARGS, getIntent().getStringExtra(GameActivity.EXTRA_ARGS));
        }
        startActivity(i);
        finish();
    }
}
