# Perfect Earth _ Beta ( I know bugs exist )

Perfect Earth turns real places into Combat Simulator arenas for Perfect Dark, on Android handhelds and phones. You draw a box around a street, a square or a park anywhere in the world, and the map maker builds it as an arena with buildings, cover, trees, rooftops you can climb, and day, dusk, night or fog. Then you play it against bots, or with friends over your local network (LAN), including against Windows PCs.

It's an unofficial fan project, built on the Perfect Dark PC port ([Dab's Mod](https://github.com/DabDavis/perfect-dark-dabs-mod) v3.15.1) and the Earth 64 map tools. It's free and not for sale.

## Map Maker
<img width="1337" height="481" alt="pd map" src="https://github.com/user-attachments/assets/c59060f3-1068-456f-a85b-136b515f5870" />

## Promo Demo Video
https://youtu.be/Jg4Vtug7xi0?si=JNdGJF8HXs_adJex

## Bring your own ROM

**No game data is included here, and none will be sent to you.** You need your own copy of the Perfect Dark ROM:

| | |
|---|---|
| **Game** | Perfect Dark (USA) (Rev 1), the NTSC final release |
| **MD5** | `e03b088b6ac9e0080440efed07c1e40f` |
| **Size** | 32 MB |
 | **ROM Name** | Rom file needs to be names to this in order to work: pd.ntsc-final.z64

- **Android:** any file name works, in `.z64`, `.n64` or `.v64` byte order. The app checks it and converts it.
- **Windows (Dab's Mod):** your rom file must be named `pd.ntsc-final.z64`, in `.z64` byte order, inside the game's `data` folder.

Other versions (PAL, Japanese, Rev 0) won't work.

## No maps included

The app comes with **no Perfect Earth maps**. Each map contains satellite photos from Google and data from mapping projects with their own terms, so maps can't be published here. Make your own with the map maker and share them privately with the people you play with. Please don't upload maps anywhere public.

Until you add maps, the game's own Combat Simulator arenas are all there.

## Get it

From the [Releases](https://github.com/hasmeni/perfectearth/releases) page:

| File | What it is |
|---|---|
| `PerfectEarth-0.5.1-public-arm64-v8a.apk` | The Android app, for 64-bit ARM devices (Android 8 or newer) |
| `PerfectEarth-MapMaker-0.5.1-public.zip` | The map maker for Windows 10 or 11, 64-bit. Node.js is included; nothing to install |

An experimental **Vulkan edition** has its own pre-release. See **Perfect Earth Vulkan (experimental)** below.

### Android

1. Install the APK. Your device may ask you to allow installs from your browser or file manager.
2. Open **Perfect Earth** and pick your ROM file when asked.
3. Choose **Play**.

### Make and add maps

1. Unzip the map maker and double-click **Start Map Maker.bat**. It opens in your browser. The included **Map Maker Guide** explains each step.
2. Find a place, draw the area (150 to 400 metres across works best), name it, choose **Build level**, then **Save zip**.
3. Copy the zip to your device. In Perfect Earth choose **Add maps**, then **Add maps from a zip**.
4. In the game: **Combat Simulator**, **Advanced Setup**, **Arena**, then **R1** for the **Mods** tab.

### Play over LAN

- Everyone must be on the same Wi-Fi or network, and everyone needs the **same copy** of each map zip.
- **Android with Android:** host from the LAN menu, and the others see the room and join.
- **Windows PCs** can join too with [Dab's Mod v3.15.1](https://github.com/DabDavis/perfect-dark-dabs-mod/releases/tag/v3.15.1), exactly that version. Unzip each map zip and copy its `pdearth5_...` folder into the game's `mods` folder.

### Make the maps better: join OpenStreetMap

If a map doesn't look like the real place, you can help fix it. Most of what the map maker builds comes from [OpenStreetMap](https://www.openstreetmap.org), the free world map anyone can edit: buildings and their heights, streets, trees and parks.

1. Make a free account at [openstreetmap.org](https://www.openstreetmap.org) with **Sign Up**.
2. Find your area, choose **Edit**, and fix what's wrong or missing. Adding the number of floors to buildings makes the biggest difference in the game.
3. After a week or two, build the map again in the map maker, and share the new zip with everyone you play with.

Map only what's really there, and trace only from the editor's own aerial photos, never from Google. The step-by-step guide is [PERFECT_EARTH_IMPROVE_MAPS_WITH_OPENSTREETMAP_2026-12-19_125945.md](PERFECT_EARTH_IMPROVE_MAPS_WITH_OPENSTREETMAP_2026-12-19_125945.md), also as [PDF](PERFECT_EARTH_IMPROVE_MAPS_WITH_OPENSTREETMAP_2026-12-19_125945.pdf). Your edits improve every app that uses OpenStreetMap, not only this game.

### How well it runs

| Device | Result |
|---|---|
| Retroid Pocket 6 | Smooth, including LAN |
| Retroid Pocket 5 | Good, with a little stutter in LAN games |
| Logitech G Cloud | Plays, but with a lot of lag |

Smaller, daytime maps run best on slower devices. Bluetooth controllers should work, but haven't been tested.

**Known gaps:** **Check for updates** in the game doesn't work on Android. A Windows PC doesn't always see rooms an Android device hosts. If that happens, try hosting from the PC.

### Perfect Earth Vulkan (experimental)

`PerfectEarth-0.5.1-vulkan-public-arm64-v8a.apk`, on its own pre-release, is the same game drawn with Vulkan instead of OpenGL. It may run smoother on some devices. It should look the same.

- **It installs beside Perfect Earth** as **Perfect Earth Vulkan**, with its own settings and maps. Use the same map zips in both.
- **It needs Vulkan 1.2 with dynamic rendering.** Recent devices, like the Retroid Pocket 6, should have it. If a device doesn't, the game starts on OpenGL by itself.
- **To see which one you got:** go to **Options**, **Extended**, **Video**, **Renderer**. **Vulkan (restart)** means Vulkan couldn't start, so the game is on OpenGL. Change it there and restart the app to switch.
- **The frame rate shows on screen,** for comparing the two. To hide it, turn off **Display FPS** on the same Video page.
- **It's experimental.** So far an earlier test build has been run on one device, a Retroid Pocket 6. Expect bugs: report missing textures, wrong colours, flicker, or a black screen after leaving and coming back to the app.

## Build it yourself

### The Android app

You need:

- **JDK 17**
- **Android SDK** with platform 35
- **Android NDK** `27.0.12077973`
- **CMake** `3.22.1`, from the SDK manager
- **Python 3**, for the language packs. Point Gradle at it with `-Ppython=C:/path/to/python.exe`

```
cd app
gradlew assembleDebug -PnoMaps -Pabis=arm64-v8a
```

The APK lands in `app/app/build/outputs/apk/debug/`. `-PnoMaps` builds it without maps. Without it, the build packs the maps in a `maps` folder beside `app` into the APK, for your own use.

`build-apk.ps1` makes the signed release build, which needs the project's release key. A release build without the key comes out unsigned.

**The Vulkan edition:** run `build-shaderc-android.ps1` once. It builds the shader compiler for Android from the NDK's own sources into `shaderc-android/`, which takes about 15 minutes. Then add `-Pvulkan` to the Gradle command, or `-Vulkan` to `build-apk.ps1`.

### The map maker

With Node.js 22 installed, from this folder:

```
node mapmaker/tools/server.mjs
```

Then open http://127.0.0.1:8067. Maps are saved in `maps/`. `python package-mapmaker.py public` makes the Windows zip, using the `node.exe` installed on the PC.

### What's where

| Folder | What it is |
|---|---|
| `app/` | The Android app: launcher, ROM import, maps, credits screen |
| `engine/` | The game engine, Dab's Mod v3.15.1 with the Android and LAN changes |
| `SDL2/` | SDL 2.32.10 |
| `mapmaker/` | The map maker: map pipeline, web page and local server |
| `earth64-main/` | The parts of Earth 64 the map maker uses |

## Credits

Perfect Earth exists thanks to:

- **Perfect Dark** by Rare, published by Microsoft. This project isn't affiliated with Rare, Microsoft or Nintendo.
- **The Perfect Dark decompilation** by Ryan Dwyer and contributors (MIT).
- **The Perfect Dark PC port** by fgsfds and contributors, including its LAN play.
- **Dab's Mod** by DabDavis, the version of the PC port this app runs.
- **Earth 64** by supermochi64 and contributors (MIT), the base of the map maker.
- **Map data:**
  - © OpenStreetMap contributors (ODbL), served by OpenFreeMap
  - building footprints from the Overture Maps Foundation
  - land cover from ESA WorldCover
  - satellite imagery © Google
  - terrain from AWS Terrain Tiles
- **Libraries:** SDL, ENet, Recast, HDiffPatch, stb_image, minimp3, LZMA, UnRAR, Leaflet and Node.js.

The full credits and licence texts are in [CREDITS.txt](CREDITS.txt).

## Licence

The Perfect Earth code is under the MIT licence: see [LICENSE](LICENSE). The projects it builds on keep their own licences, in their folders and in CREDITS.txt.
