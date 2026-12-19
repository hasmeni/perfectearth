package com.pdearth.game;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Whose work this is built on: assets/credits.txt. Back is first, so the d-pad then scrolls the text; B leaves too. */
public class CreditsActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad * 2, pad, pad * 2, pad);

        TextView title = new TextView(this);
        title.setText("Credits");
        title.setTextSize(26);
        box.addView(title);

        Button back = new Button(this);
        back.setText("Back");
        back.setOnClickListener(v -> finish());
        box.addView(back);

        TextView text = new TextView(this);
        text.setTextSize(15);
        text.setPadding(0, pad / 2, 0, pad / 2);
        text.setText(read());
        box.addView(text);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.addView(box);
        setContentView(scroll);
        back.requestFocus(); // with nothing else to focus below it, down scrolls the text
    }

    private String read() {
        try (InputStream in = getAssets().open("credits.txt")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
            }
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "The credits could not be read.";
        }
    }
}
