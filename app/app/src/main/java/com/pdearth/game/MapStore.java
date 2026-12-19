package com.pdearth.game;

import android.content.Context;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.EOFException;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/** The maps on this device: which came with the app, which the player added, and adding one from a zip. */
final class MapStore {
    /** The engine has 162 stage numbers for extra maps; some are left for maps a LAN host sends. */
    private static final int MAX_MAPS = 140;
    private static final long MAX_BYTES = 1500L * 1024 * 1024;
    private static final long MAX_FILE = 64L * 1024 * 1024;
    private static final int MAX_ENTRIES = 100_000;
    private static final Pattern FOLDER = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,39}");
    // <anything/>folder/modconfig.txt, folder/files/..., folder/textures/...
    private static final Pattern WANTED =
            Pattern.compile("(?:.*/)?([^/]+)/(modconfig\\.txt|(?:files|textures)/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+)");
    private static final Pattern MAP_LINE = Pattern.compile("^\\s*map\\s+\"([^\"]+)\"", Pattern.MULTILINE);

    static final class BadZip extends Exception {
        BadZip(String message) { super(message); }
    }

    static final class Entry {
        final String folder;
        final String name;
        Entry(String folder, String name) { this.folder = folder; this.name = name; }
    }

    interface Progress { void at(int files); }

    private MapStore() { }

    static File mods(Context ctx) { return new File(ctx.getFilesDir(), "mods"); }
    static File stamp(Context ctx) { return new File(ctx.getFilesDir(), "maps.installed"); }

    /** Folder names the player added, and those the app put there itself. */
    static Set<String> added(Context ctx) throws IOException {
        return readList(new File(ctx.getFilesDir(), "maps.added"));
    }

    static Set<String> bundled(Context ctx) throws IOException {
        return readList(new File(ctx.getFilesDir(), "maps.bundled"));
    }

    static void setBundled(Context ctx, Set<String> names) throws IOException {
        writeList(new File(ctx.getFilesDir(), "maps.bundled"), names);
    }

    private static Set<String> readList(File f) throws IOException {
        Set<String> out = new TreeSet<>();
        if (f.exists()) {
            for (String s : Files.readAllLines(f.toPath(), StandardCharsets.UTF_8)) {
                if (!s.trim().isEmpty()) {
                    out.add(s.trim());
                }
            }
        }
        return out;
    }

    private static void writeList(File f, Set<String> names) throws IOException {
        File part = new File(f.getPath() + ".part");
        Files.write(part.toPath(), names, StandardCharsets.UTF_8);
        if (!part.renameTo(f)) {
            throw new IOException("could not save " + f.getName());
        }
    }

    static List<Entry> listAdded(Context ctx) throws IOException {
        List<Entry> out = new ArrayList<>();
        for (String folder : added(ctx)) {
            File dir = new File(mods(ctx), folder);
            if (dir.isDirectory()) {
                out.add(new Entry(folder, nameOf(dir, folder)));
            }
        }
        out.sort((a, b) -> a.name.compareToIgnoreCase(b.name));
        return out;
    }

    static int count(Context ctx) {
        File[] dirs = mods(ctx).listFiles(f -> new File(f, "modconfig.txt").isFile());
        return dirs == null ? 0 : dirs.length;
    }

    /** Adds every map in the zip; returns their names. Nothing changes unless the whole zip could be read. */
    static List<String> add(Context ctx, InputStream raw, Progress progress) throws IOException, BadZip {
        synchronized (MapInstall.class) { // never while the app's own maps are being unpacked
            File temp = new File(ctx.getFilesDir(), "maps.adding");
            delete(temp);

            try {
                unpack(raw, temp, progress);
                return moveIn(ctx, temp);
            } catch (ZipException | EOFException | IllegalArgumentException e) { // the last: names that are not UTF-8
                throw new BadZip("That zip file is damaged, or is not a zip.");
            } finally {
                delete(temp);
            }
        }
    }

    private static void unpack(InputStream raw, File temp, Progress progress) throws IOException, BadZip {
        byte[] buf = new byte[64 * 1024];
        long total = 0;
        int entries = 0;
        int files = 0;
        Set<String> folders = new HashSet<>();

        if (!temp.mkdirs()) {
            throw new IOException("could not make a folder to unpack into");
        }

        try (ZipInputStream zip = new ZipInputStream(new BufferedInputStream(raw, 256 * 1024))) {
            ZipEntry e;

            while ((e = zip.getNextEntry()) != null) {
                if (++entries > MAX_ENTRIES) {
                    throw new BadZip("That zip has too many files in it to be maps.");
                }

                String path = e.getName().replace('\\', '/');
                Matcher m = WANTED.matcher(path);

                if (e.isDirectory() || Arrays.asList(path.split("/")).contains("..") || !m.matches()
                        || !FOLDER.matcher(m.group(1)).matches()) {
                    continue; // readme files and the like: not part of a map
                }

                folders.add(m.group(1));
                if (folders.size() > MAX_MAPS) {
                    throw new BadZip("That zip holds more than " + MAX_MAPS + " maps.");
                }

                File out = new File(new File(temp, m.group(1)), m.group(2));
                if (!out.getCanonicalPath().startsWith(temp.getCanonicalPath() + File.separator)) {
                    throw new BadZip("That zip has a bad file name in it.");
                }
                out.getParentFile().mkdirs();

                long size = 0;
                try (OutputStream o = new FileOutputStream(out)) {
                    int n;
                    while ((n = zip.read(buf)) > 0) {
                        size += n;
                        total += n;
                        if (size > MAX_FILE || total > MAX_BYTES) {
                            throw new BadZip("That zip is too big to be maps.");
                        }
                        o.write(buf, 0, n);
                    }
                }

                if (files++ % 50 == 0) {
                    if (temp.getUsableSpace() < 100L * 1024 * 1024) {
                        throw new BadZip("There is not enough free space on this device.");
                    }
                    progress.at(files);
                }
            }
        }

        if (entries == 0) {
            throw new BadZip("That file is not a zip, or it is empty.");
        }
    }

    private static List<String> moveIn(Context ctx, File temp) throws IOException, BadZip {
        File mods = mods(ctx);
        List<File> good = new ArrayList<>();
        File[] dirs = temp.listFiles();

        for (File d : dirs == null ? new File[0] : dirs) {
            if (isMap(d)) {
                good.add(d);
            }
        }

        if (good.isEmpty()) {
            throw new BadZip("There is no PD Earth map in that zip. It should hold the map's folder, "
                    + "with modconfig.txt, files and textures inside.");
        }

        int fresh = 0;
        for (File d : good) {
            if (!new File(mods, d.getName()).exists()) {
                fresh++;
            }
        }
        if (count(ctx) + fresh > MAX_MAPS) {
            throw new BadZip("That would make more than " + MAX_MAPS + " maps. Remove some first.");
        }

        if (!mods.isDirectory() && !mods.mkdirs()) {
            throw new IOException("could not make the maps folder");
        }

        // Noted first: a stop half way leaves a name with no folder, which is ignored, never a folder nobody lists
        Set<String> added = added(ctx);
        for (File d : good) {
            added.add(d.getName());
        }
        writeList(new File(ctx.getFilesDir(), "maps.added"), added);

        List<String> names = new ArrayList<>();
        for (File d : good) {
            File dest = new File(mods, d.getName());
            delete(dest);
            if (!d.renameTo(dest)) {
                throw new IOException("could not save " + d.getName());
            }
            names.add(nameOf(dest, d.getName()));
        }
        Collections.sort(names, String.CASE_INSENSITIVE_ORDER);
        return names;
    }

    static void remove(Context ctx, String folder) throws IOException {
        synchronized (MapInstall.class) {
            Set<String> added = added(ctx);
            if (!FOLDER.matcher(folder).matches() || !added.remove(folder)) {
                return;
            }
            delete(new File(mods(ctx), folder));
            writeList(new File(ctx.getFilesDir(), "maps.added"), added);
            if (bundled(ctx).contains(folder)) {
                stamp(ctx).delete(); // it stood in for one of the app's own, which comes back at the next start
            }
        }
    }

    /** Made by PD Earth, and with the parts a map needs. */
    private static boolean isMap(File dir) throws IOException {
        File config = new File(dir, "modconfig.txt");
        if (!config.isFile() || config.length() > 64 * 1024 || !new File(dir, "files").isDirectory()) {
            return false;
        }
        String text = new String(Files.readAllBytes(config.toPath()), StandardCharsets.UTF_8);
        return text.startsWith("# Generated by pd-earth") && MAP_LINE.matcher(text).find();
    }

    private static String nameOf(File dir, String otherwise) {
        try (BufferedReader in = new BufferedReader(new FileReader(new File(dir, "modconfig.txt")))) {
            String line;
            while ((line = in.readLine()) != null) {
                Matcher m = MAP_LINE.matcher(line);
                if (m.find()) {
                    return m.group(1);
                }
            }
        } catch (IOException e) {
            return otherwise;
        }
        return otherwise;
    }

    static void delete(File f) {
        File[] children = f.listFiles();
        if (children != null) {
            for (File c : children) {
                delete(c);
            }
        }
        f.delete();
    }
}
