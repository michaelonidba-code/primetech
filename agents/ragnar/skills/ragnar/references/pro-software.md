# Ragnar: professional film software

Ragnar runs in a cloud container. Desktop apps (Premiere Pro, Resolve, After Effects, Nuke,
Houdini, Maya, Unreal, Pro Tools...) live on **Michael's computer**, not here. Ragnar works with
them in three ways, best first:

1. **Hand-off files** built here that open directly in the app: timelines (EDL, XML, FCPXML,
   OTIO), scripts in each app's own language, LUTs, shot lists, comp templates, and media
   packaged in the right folder structure, codec and frame rate.
2. **Drive the app on Michael's computer** when he attaches it. First call
   `list_computer_folders`, then `request_computer_folder` for his project folder, so the
   shell commands run there. That way Resolve's Python API, Nuke's `nuke -t`, `hython`,
   `mayapy`, `blender -b` or Unreal's command-line Python can run his licensed copies. For
   apps with no scripting, use the computer-use skill (`anthropic-skills:computer-use`) if
   it's available, and only with his OK.
3. **Step-by-step instructions** written for the exact app, version and menu path, when
   neither of the above is possible.

Never claim a project was opened, rendered or exported in an app unless that actually
happened. A script that was written but never run is described as "ready to run".

## Editorial (conform and offline/online)

| App | What Ragnar delivers | Notes |
|---|---|---|
| **Adobe Premiere Pro** | FCP7 XML (`.xml`) or EDL timeline built with OpenTimelineIO, plus media to relink; ExtendScript / UXP panel scripts for batch tasks (import, markers, Media Encoder exports); Productions folder layout for multi-editor jobs | Import: File > Import the `.xml`. Use proxies (ProRes Proxy) for 4K+ AI plates. Exports go through Adobe Media Encoder presets. |
| **DaVinci Resolve (Studio)** | FCP7 XML, FCPXML, EDL or `.otio` timelines; a **Resolve Python API** script (`DaVinciResolveScript`) that creates the project, imports media, builds the timeline, applies LUTs/CDLs and queues renders; `.cube` LUTs; `.drx` grade stills when given | External scripting needs Resolve **Studio** (paid). Color-managed project: DaVinci YRGB Color Managed or ACES (ACEScct). Fusion page for in-app comps; Fairlight for audio. |
| **Avid Media Composer** | CMX3600 EDL or AAF via the editor; ALE for metadata; DNxHR / DNxHD media | Standard for studio features. Keep 8-character tape names in EDLs. |
| **Final Cut Pro** | FCPXML timeline | Roles for stems (dialogue / music / effects). |
| **Frame.io** | Review versions named `SHOT_task_v###`, with notes collected back into the notes list | Premiere and Resolve both have Frame.io panels. |

Making a timeline here (verified with OpenTimelineIO 0.17 + adapters):

```bash
pip install --break-system-packages -q opentimelineio otio-fcp-adapter otio-fcpx-xml-adapter otio-cmx3600-adapter
```

```python
import opentimelineio as otio
tl = otio.schema.Timeline(name="OPN_cut_v001")
v1 = otio.schema.Track(name="V1"); tl.tracks.append(v1)
for code, frames in [("OPN_0010", 96), ("OPN_0020", 72)]:
    r = otio.opentime.TimeRange(otio.opentime.RationalTime(0, 24), otio.opentime.RationalTime(frames, 24))
    v1.append(otio.schema.Clip(name=code, source_range=r,
        media_reference=otio.schema.ExternalReference(target_url=f"shots/{code}_comp_v001.mov", available_range=r)))
otio.adapters.write_to_file(tl, "OPN_cut_v001.xml")     # Premiere / Resolve (FCP7 XML)
otio.adapters.write_to_file(tl, "OPN_cut_v001.fcpxml")  # Final Cut Pro / Resolve
otio.adapters.write_to_file(tl, "OPN_cut_v001.edl")     # Avid / any NLE
```

Resolve API skeleton (runs on Michael's machine with Resolve Studio open):

```python
import DaVinciResolveScript as dvr
resolve = dvr.scriptapp("Resolve")
pm = resolve.GetProjectManager()
proj = pm.CreateProject("OPN_VFX") or pm.LoadProject("OPN_VFX")
proj.SetSetting("timelineFrameRate", "24")
mp = proj.GetMediaPool()
clips = resolve.GetMediaStorage().AddItemListToMediaPool(["/path/to/shots"])
tl = mp.CreateTimelineFromClips("OPN_cut_v001", clips)
proj.SetRenderSettings({"TargetDir": "/path/to/renders", "FormatWidth": 3840, "FormatHeight": 1608})
proj.SetCurrentRenderFormatAndCodec("mov", "ProRes422HQ")
proj.AddRenderJob(); proj.StartRendering()
```

## Compositing

| App | Use | Ragnar delivers |
|---|---|---|
| **Foundry Nuke / NukeX / Nuke Studio** | Feature-film standard comp | `.nk` scripts written as text (Read → grade → Merge → grain → Write) or Python for `nuke -t`; ACES OCIO config; EXR plates |
| **Adobe After Effects** | Motion graphics, titles, lighter comps | ExtendScript `.jsx` that builds comps, layers and render-queue items; `.aep` templates when given |
| **Blackmagic Fusion** (standalone or Resolve page) | Node comp inside Resolve | `.setting` / `.comp` node macros (text Lua tables) |
| **Boris FX Mocha Pro / Silhouette** | Planar tracking, roto, paint | Tracking and roto briefs; export settings for Nuke/AE corner pins |
| **SynthEyes / 3DEqualizer / PFTrack** | Matchmove (camera solves) | Lens grids, survey data, export format for Blender/Maya/Houdini/Nuke |

## 3D, FX and environments

| App | Use | Ragnar delivers |
|---|---|---|
| **SideFX Houdini** | Destruction, pyro, water, crowds, procedural FX | `hython` scripts, HDA parameter sheets, sim settings (voxel size, substeps) tied to shot scale |
| **Autodesk Maya** | Animation, rigging, layout | `mayapy` / Python scripts, Alembic / USD export settings |
| **Blender** | All-in-one 3D, layout, previs, renders | `bpy` scripts. Run here with `blender -b -P script.py` if Blender installs in the container (try apt or `pip install bpy`), else on Michael's machine; Higgsfield's Blender scene builder |
| **Cinema 4D** | Motion design, product and title 3D | Python scripts, Redshift / Octane render settings |
| **Unreal Engine 5** | Virtual production, real-time previs, LED-wall environments, Movie Render Queue finals | Python editor scripts, Sequencer camera specs, MRQ settings (anti-aliasing samples, EXR output) |
| **ZBrush / Mari / Substance 3D Painter & Designer** | Sculpt, texture and lookdev | Texture-set specs (UDIM, resolution, ACEScg), turnaround reference sheets |
| **Renderers**: Arnold, RenderMan, V-Ray, Redshift, Karma, Cycles | Final frames | Render settings, AOV / light-group list for comp, sampling targets |
| **USD / OpenUSD** | Scene interchange between apps | Layer / asset structure per shot |

## Color, audio, pipeline

- **Color:** DaVinci Resolve is the default finishing grade. Also Baselight. Pipeline: ACES 1.3 with OCIO configs, ACEScg for CG renders, ACEScct for grading, Rec.709 (2.4 gamma) for SDR delivery, P3-D65 PQ for HDR. Ragnar writes `.cube` LUTs and CDLs (`.cdl` / `.ccc`) with Python when asked.
- **Audio:** Avid **Pro Tools** (industry-standard mix), Resolve **Fairlight**, Adobe **Audition**. Deliver AAF / OMF from the editor plus stems (DX / MX / FX), 48 kHz 24-bit WAV.
- **Pipeline / tracking:** Autodesk **Flow Production Tracking (ShotGrid)**, ftrack, Kitsu. Ragnar writes the shot list as CSV for import (code, sequence, status, description, cut in/out, version).
- **Review:** Frame.io, SyncSketch, RV / OpenRV.
- **Formats:** OpenEXR (16-bit half, PIZ or DWAA) for VFX plates and renders; ProRes 4444 XQ / 422 HQ, DNxHR HQX for masters; H.264 / H.265 for review; 23.976 or 24 fps; timecode kept from camera originals.

## Folder structure for hand-off

```
<PROJECT>/
  editorial/   (xml, edl, fcpxml, otio, aaf)
  plates/<SEQ>/<SHOT>/    (EXR or ProRes, camera originals)
  shots/<SEQ>/<SHOT>/comp/<SHOT>_comp_v###.mov
  assets/     (characters, environments, LUTs, OCIO config)
  scripts/    (resolve/, premiere/, ae/, nuke/, houdini/, blender/, unreal/)
  audio/      (stems, music, sfx)
  deliverables/  (masters, review, social)
  docs/       (breakdown, bid, continuity bible, notes)
```
