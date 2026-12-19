package com.pdearth.game;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Takes the player's own ROM, in any of the three N64 byte orders, and keeps it as the engine wants it. */
final class RomImport {
    static final int SIZE = 32 * 1024 * 1024;
    /** Perfect Dark (USA) (Rev 1), big-endian: the one ROM the engine runs on. */
    static final String MD5 = "e03b088b6ac9e0080440efed07c1e40f";

    static final class BadRom extends Exception {
        BadRom(String message) { super(message); }
    }

    private RomImport() { }

    static File romFile(File filesDir) {
        return new File(filesDir, "data/pd.ntsc-final.z64");
    }

    static boolean isInstalled(File filesDir) {
        // Checked in full when it was imported, and only ever moved into place whole
        return romFile(filesDir).length() == SIZE;
    }

    static void install(InputStream in, File filesDir) throws IOException, BadRom {
        byte[] rom = new byte[SIZE];
        int len = 0;
        int n;

        while (len < SIZE && (n = in.read(rom, len, SIZE - len)) > 0) {
            len += n;
        }

        if (len != SIZE || in.read() != -1) {
            throw new BadRom("That file is not a Perfect Dark ROM: it should be exactly 32 MB. "
                    + "If it is in a zip, unpack it first.");
        }

        toBigEndian(rom);

        if (!MD5.equals(md5(rom))) {
            throw new BadRom("That is not the version the game needs. "
                    + "It has to be Perfect Dark (USA) (Rev 1), also called US V1.1, and not modified.");
        }

        File dest = romFile(filesDir);
        File part = new File(dest.getPath() + ".part");
        File dir = dest.getParentFile();

        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IOException("could not make " + dir);
        }

        try (OutputStream out = new FileOutputStream(part)) {
            out.write(rom);
        }

        if (!part.renameTo(dest)) {
            throw new IOException("could not save the ROM");
        }
    }

    private static void toBigEndian(byte[] b) throws BadRom {
        int magic = (b[0] & 0xff) << 24 | (b[1] & 0xff) << 16 | (b[2] & 0xff) << 8 | (b[3] & 0xff);

        if (magic == 0x80371240) { // .z64
            return;
        } else if (magic == 0x37804012) { // .v64: each pair of bytes swapped
            for (int i = 0; i < b.length; i += 2) {
                byte t = b[i];
                b[i] = b[i + 1];
                b[i + 1] = t;
            }
        } else if (magic == 0x40123780) { // .n64: each four reversed
            for (int i = 0; i < b.length; i += 4) {
                byte t0 = b[i];
                byte t1 = b[i + 1];
                b[i] = b[i + 3];
                b[i + 1] = b[i + 2];
                b[i + 2] = t1;
                b[i + 3] = t0;
            }
        } else {
            throw new BadRom("That file is not an N64 ROM.");
        }
    }

    private static String md5(byte[] b) {
        try {
            StringBuilder s = new StringBuilder();
            for (byte x : MessageDigest.getInstance("MD5").digest(b)) {
                s.append(String.format("%02x", x));
            }
            return s.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
