package com.pdearth.game;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.os.Build;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Puts the maps the APK carries where the engine looks for mods, once per installed version. */
final class MapInstall {
    private static final int MAX_NAME = 15; // the engine's NETLOBBY_MAXUSER
    /** What 0.3 and 0.4 brought: they kept no list. */
    private static final String[] OLD_MAPS = {
        "pdearth_amsterdam", "pdearth_citadelpar", "pdearth_compton", "pdearth_earth",
        "pdearth_grandcircu", "pdearth_jfk", "pdearth_kittyhawk", "pdearth_london",
        "pdearth_miamicity", "pdearth_russianhil", "pdearth_spanishtow", "pdearth_stephanspl",
        "pdearth_tidewater", "pdearth_timessquar", "pdearth_westminste", "pdearth_yonkersny",
        "pdearth_yoyo"
    };

    private MapInstall() { }

    interface Progress { void at(int percent); }

    // synchronized: leaving the app and coming back mid-unpack must not start a second one over the first
    static synchronized void run(Context ctx, Progress progress) throws IOException {
        File files = ctx.getFilesDir();
        File stamp = MapStore.stamp(ctx);
        // the install time, so a rebuilt APK with the same version number counts too
        String want = Long.toString(apkTime(ctx));

        if (!stamp.exists() || !want.equals(new String(Files.readAllBytes(stamp.toPath()), StandardCharsets.UTF_8))) {
            unpack(ctx, new File(files, "mods"), progress);
            Files.write(stamp.toPath(), want.getBytes(StandardCharsets.UTF_8));
        }

        File ini = new File(files, "pd.ini");

        if (!ini.exists()) {
            // Every installed map in the Arena list, with their photo textures,
            // and no notices about desktop builds. The engine fills in the rest.
            // The device's name is the player's on the LAN pages until they type another.
            String name = Build.MODEL.replaceAll("[^A-Za-z0-9 _-]", "").trim();
            if (name.length() > MAX_NAME) {
                name = name.substring(0, MAX_NAME).trim();
            }
            Files.write(ini.toPath(),
                    ("[Mod]\nMapMods=*\nLoadTextures=1\nUpdateNotice=0\nPatchNotesPopup=0\n"
                    // Perfect Earth Vulkan: Vulkan first (OpenGL if it cannot start), and the frame rate on screen to compare
                    + (BuildConfig.VULKAN ? "[Video]\nRenderer=1\nDisplayFPS=1\n" : "")
                    + "[Net]\nLanName=" + name + "\n")
                            .getBytes(StandardCharsets.UTF_8));
        }
    }

    private static long apkTime(Context ctx) {
        try {
            return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).lastUpdateTime;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private static void unpack(Context ctx, File mods, Progress progress) throws IOException {
        Set<String> bundled = new HashSet<>();
        Set<String> added = MapStore.added(ctx); // the player's own version of a map wins over the app's
        // What an earlier version of the app put here and this one does not bring is taken away at the end
        Set<String> before = MapStore.bundled(ctx);
        if (before.isEmpty()) {
            before.addAll(Arrays.asList(OLD_MAPS));
        }
        Set<String> replaced = new HashSet<>();
        Set<File> made = new HashSet<>();
        byte[] buf = new byte[64 * 1024];
        // maps.zip is stored uncompressed in the APK (build.gradle), so its length is known
        long total;
        try (AssetFileDescriptor fd = ctx.getAssets().openFd("maps.zip")) {
            total = fd.getLength();
        } catch (FileNotFoundException none) {
            // The public build carries no maps. Maps an earlier install brought stay where they are.
            return;
        }
        long done = 0;
        int shown = -1;

        try (InputStream in = new BufferedInputStream(ctx.getAssets().open("maps.zip"), 256 * 1024);
             ZipInputStream zip = new ZipInputStream(in)) {
            ZipEntry e;

            while ((e = zip.getNextEntry()) != null) {
                File out = new File(mods, e.getName());

                if (e.getName().startsWith("/") || Arrays.asList(e.getName().split("/")).contains("..")) {
                    throw new IOException("bad path in maps.zip: " + e.getName());
                }

                // Replace each bundled map whole; mods that did not come with the app are left alone
                String map = e.getName().split("/")[0];
                bundled.add(map);
                if (added.contains(map)) {
                    continue;
                }
                if (replaced.add(map)) {
                    MapStore.delete(new File(mods, map));
                }

                if (e.isDirectory()) {
                    out.mkdirs();
                    continue;
                }

                if (made.add(out.getParentFile())) {
                    out.getParentFile().mkdirs();
                }

                try (OutputStream o = new FileOutputStream(out)) {
                    int n;
                    while ((n = zip.read(buf)) > 0) {
                        o.write(buf, 0, n);
                    }
                }

                // sizes are known once an entry has been read
                done += Math.max(0, e.getCompressedSize()) + 2L * e.getName().length() + 100;
                int percent = (int) Math.min(99, done * 100 / Math.max(1, total));
                if (percent != shown) {
                    shown = percent;
                    progress.at(percent);
                }
            }
        }

        for (String map : before) {
            if (!bundled.contains(map) && !added.contains(map)) {
                MapStore.delete(new File(mods, map));
            }
        }
        MapStore.setBundled(ctx, bundled);
    }
}
