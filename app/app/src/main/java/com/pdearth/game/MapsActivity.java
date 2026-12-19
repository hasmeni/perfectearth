package com.pdearth.game;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
import java.util.List;

/** Add maps from zip files, and remove them again. Also what opens a zip sent or opened with this app. */
public class MapsActivity extends Activity {
    private static final int PICK_ZIP = 1;

    private TextView text;
    private Button add;
    private Button done;
    private ProgressBar progress;
    private LinearLayout list;
    private boolean busy;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad * 2, pad, pad * 2, pad);

        TextView title = new TextView(this);
        title.setText("Maps");
        title.setTextSize(26);
        box.addView(title);

        text = new TextView(this);
        text.setTextSize(16);
        text.setPadding(0, pad / 2, 0, pad / 2);
        box.addView(text);

        progress = new ProgressBar(this);
        box.addView(progress);

        LinearLayout row = new LinearLayout(this);
        add = new Button(this);
        add.setText("Add maps from a zip");
        add.setOnClickListener(v -> pick());
        row.addView(add);
        done = new Button(this);
        done.setText("Done");
        done.setOnClickListener(v -> leave());
        row.addView(done);
        box.addView(row);

        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(0, pad / 2, 0, 0);
        box.addView(list);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true); // clear of the status and navigation bars
        scroll.addView(box);
        setContentView(scroll);

        show(null);
        add.requestFocus();

        Uri sent = state == null ? sentFile(getIntent()) : null;
        if (sent != null) {
            // another app sent this: say what is about to happen and let the player decide
            new AlertDialog.Builder(this)
                    .setTitle("Add maps")
                    .setMessage("Add the maps in this zip file to the game?")
                    .setPositiveButton("Add", (d, w) -> install(sent))
                    .setNegativeButton("Cancel", null)
                    .show();
        }
    }

    @SuppressWarnings("deprecation") // the typed getParcelableExtra needs Android 13
    private static Uri sentFile(Intent i) {
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) {
            uri = i.getData();
        } else if (Intent.ACTION_SEND.equals(i.getAction())) {
            uri = i.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        // only what another app offers through a provider, never a path into this app's own storage
        return uri != null && "content".equals(uri.getScheme()) ? uri : null;
    }

    private void leave() {
        if (isTaskRoot()) {
            startActivity(new Intent(this, LauncherActivity.class));
        }
        finish();
    }

    private void pick() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*"); // some file managers give zips another type; the contents are checked
        try {
            startActivityForResult(i, PICK_ZIP);
        } catch (android.content.ActivityNotFoundException e) {
            show("This device has no file picker.");
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_ZIP && result == RESULT_OK && data != null && data.getData() != null) {
            install(data.getData());
        }
    }

    private void install(Uri uri) {
        if (busy) {
            return;
        }
        working("Adding maps…");

        new Thread(() -> {
            String message;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) {
                    throw new IOException("no such file");
                }
                List<String> names = MapStore.add(getApplicationContext(), in,
                        files -> runOnUiThread(() -> text.setText("Adding maps… " + files + " files")));
                String them = names.size() == 1 ? "it" : "them";
                message = "Added: " + String.join(", ", names) + ".\n" + (GameActivity.running
                        ? "Close the game and start it again to see " + them + "."
                        : "Find " + them + " in the game under Combat Simulator > Arena.");
            } catch (MapStore.BadZip e) {
                message = e.getMessage();
            } catch (IOException | SecurityException e) {
                Log.w("pd", "adding maps", e);
                message = "Could not add the maps: " + e.getMessage();
            }
            finished(message);
        }).start();
    }

    private void remove(MapStore.Entry map) {
        new AlertDialog.Builder(this)
                .setTitle("Remove " + map.name + "?")
                .setMessage("It is deleted from this device. You can add it again from its zip.")
                .setPositiveButton("Remove", (d, w) -> {
                    working("Removing " + map.name + "…");
                    new Thread(() -> {
                        String message = "Removed " + map.name + ".";
                        try {
                            MapStore.remove(getApplicationContext(), map.folder);
                        } catch (IOException e) {
                            message = "Could not remove it: " + e.getMessage();
                        }
                        finished(message);
                    }).start();
                })
                .setNegativeButton("Keep", null)
                .show();
    }

    private void working(String message) {
        busy = true;
        text.setText(message);
        progress.setVisibility(View.VISIBLE);
        add.setEnabled(false);
        done.setEnabled(false);
        list.setVisibility(View.GONE);
    }

    private void finished(String message) {
        runOnUiThread(() -> {
            busy = false;
            if (!isDestroyed()) {
                show(message);
                done.requestFocus();
            }
        });
    }

    private void show(String message) {
        progress.setVisibility(View.GONE);
        add.setEnabled(true);
        done.setEnabled(true);
        list.setVisibility(View.VISIBLE);
        list.removeAllViews();

        List<MapStore.Entry> maps;
        try {
            maps = MapStore.listAdded(this);
        } catch (IOException e) {
            text.setText("Could not read the list of maps: " + e.getMessage());
            return;
        }

        text.setText((message == null
                ? "Choose a zip file made by PD Earth on your PC. It can hold one map or several." : message)
                + "\n\n" + MapStore.count(this) + " maps on this device, " + maps.size() + " added by you.");

        for (MapStore.Entry m : maps) {
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.CENTER_VERTICAL);
            Button del = new Button(this);
            del.setText("Remove");
            del.setContentDescription("Remove " + m.name);
            del.setOnClickListener(v -> remove(m));
            row.addView(del);
            TextView name = new TextView(this);
            name.setText("  " + m.name);
            name.setTextSize(18);
            row.addView(name);
            list.addView(row);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (!busy) {
            leave();
        }
    }
}
