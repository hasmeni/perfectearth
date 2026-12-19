# Perfect Earth map maker: guide

**Written:** Saturday 19 December 2026, 12:07 PM

The Perfect Earth app on GitHub comes with no maps: you make your own here. The map maker turns a real place into a Perfect Earth map. You draw a box on a satellite map, give it a name, and it builds the map. Then you add it on your Android device or Windows PC. It runs on your own Windows PC: nothing to install, and no ROM needed.

## What you need

| | |
|---|---|
| **Windows** | Windows 10 or 11, 64-bit |
| **Internet** | To fetch the map data and photos while building |
| **Space** | About 150 MB, plus 5 to 25 MB for each map you make |
| **A web browser** | Any modern one. The map maker opens in it |

## Install

1. Copy `PerfectEarth-MapMaker-0.5.1-public.zip` to your PC.
2. Right-click the zip and choose **Properties**. If there's an **Unblock** box at the bottom, tick it and choose **OK**. This stops Windows asking about each file.
3. Right-click the zip, choose **Extract All**, and extract it somewhere with a short path, for example `C:\Games`.

You get a folder named `PerfectEarth-MapMaker-0.5.1-public`.

## Start it

1. Open the folder and double-click **Start Map Maker.bat**.
2. If Windows shows **"Windows protected your PC"**, choose **More info**, then **Run anyway**.
3. A black window opens, then the map maker opens in your browser. If the browser doesn't open, go to **http://127.0.0.1:8067** yourself.

Keep the black window open while you use the map maker. Close it to stop.

## Make a map

1. **Find the place.** Type it in the search box and choose **Go**, or drag and zoom the map.
2. **Draw the area.** Choose **Draw area**, then drag a box over the map. The size shows underneath. 150 to 400 metres across works best. The limit is 640 metres.
3. **Name it.** Use a name of your own. See **Names** below.
4. **Pick the look.** **Time and weather** offers day, dusk, night or fog. **Music** picks a Perfect Dark tune. Leave either alone to let the map maker choose.
5. **Build it.** Choose **Build level**. It takes a minute or two. Progress shows underneath. It ends with **done**.
6. **Save it.** Under **Your maps**, choose **Save zip** next to the map. Your browser saves the zip, usually to **Downloads**.

The map is also kept in the `maps` folder inside the map maker's folder.

### Names

- Only the first 10 letters and numbers count, ignoring spaces and capitals. "Main Street Park" and "Mainstreet Plaza" count as the same name, so the second replaces the first.
- Use a name nobody you play with has used for a different place. Two different maps with the same name replace each other, and LAN games won't load the map.

## Add your map to the game

**On Android:**

1. Copy the zip to your device, for example into **Download**.
2. Open Perfect Earth. After it has your ROM, on the start screen choose **Add maps**, then **Add maps from a zip**, and pick the zip.
3. Choose **Done**, then **Play**.
4. In the game, go to **Combat Simulator**, **Advanced Setup**, **Arena**, and press **R1** for the **Mods** tab.

**On Windows (Dab's Mod v3.15.1):** unzip it and copy the `pdearth5_...` folder into the game's `mods` folder.

**Playing together:** everyone needs the same zip. Send yours to the others, and make sure everyone adds the same copy. If a map is rebuilt, its zip changes, so send the new one to everyone.

## Tips for good maps

- **City centres work best.** Their buildings are well mapped, with heights. Some suburbs and villages only have outlines, so buildings come out at a guessed height.
- **Smaller is smoother.** A large, dense area draws more and runs slower, especially on slower handhelds. 200 to 300 metres is a good start.
- **Night maps** have lit windows and street lamps. They look great but draw a little more.
- **Rooftops:** concrete ramps with handrails lead up to several roofs on each map.

## If something goes wrong

| Problem | What to do |
|---|---|
| **The browser shows "can't connect"** | The black window must still be open. Wait a few seconds and reload the page |
| **The black window closes at once** | Unzip the whole package again, and start it from the unzipped folder, not from inside the zip |
| **"Area is too big" or "too small"** | Keep it between 60 and 640 metres across |
| **"A build is already running"** | Wait for the first one to finish. It builds one map at a time |
| **A build fails partway** | Usually the internet connection. Choose **Build level** again |
| **The game says "There is no PD Earth map in that zip"** | Use the zip from **Save zip**. Don't unzip and zip it again yourself |
| **A map runs slowly** | Build it again with a smaller area, or in day instead of night |

## What it sends over the internet

The place you search for, and the area you draw. It fetches map data, building data and satellite photos for that area. It sends nothing about you, and it doesn't need an account.

## Keep your maps private

The satellite photos in each map come from Google, and other parts come from mapping projects with their own rules. Make maps for yourself and share them privately with the people you play with. Please don't publish them, upload them to public sites, or offer them for download. That's why the app on GitHub comes with no maps.

## Credits

- **Map maker:** based on Earth 64 by supermochi64 and contributors (MIT licence).
- **Map data:** © OpenStreetMap contributors (ODbL), served by OpenFreeMap; building footprints from Overture Maps Foundation; land cover ESA WorldCover 2021; satellite imagery © Google; terrain from AWS Terrain Tiles. The map behind the drawing box is © Esri, Maxar, Earthstar Geographics. Search by Nominatim.
- **Runs on:** Node.js (its licence is in the `node` folder) and Leaflet.
- **Perfect Dark** is © Rare, published by Microsoft. This is an unofficial fan tool, not affiliated with Rare, Microsoft or Nintendo.

The full credits are in `CREDITS.txt`.
