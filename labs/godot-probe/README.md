# The Godot host probe (labs)

A four-file Godot 4.4 project whose `_ready` binds the embedded binding's
callbacks on `window` (`gsObserve`, `gsAct`, `gsEvents`, `gsSee`) and publishes
JSON text to `window.__gsOut`. `labs/qc-godot.mjs` exports it, serves it, and
drives the SHIPPED IIFE facade through Godot's real `JavaScriptBridge` in
Chromium.

```bash
# 1. Godot 4.4.x + export templates (outside the repo)
#    templates go to ~/.local/share/godot/export_templates/4.4.1.stable/
# 2. export this project
godot --headless --path labs/godot-probe --import
godot --headless --path labs/godot-probe --export-release "Web" /tmp/gs-godot-out/index.html
# 3. drive it (playwright + chromium must be resolvable from labs/qc-godot.mjs)
GODOT_OUT=/tmp/gs-godot-out GAMESTRUCT_QC_DEPS=1 node labs/qc-godot.mjs
```

The export is the no-threads variant, so no COOP/COEP headers are needed and a
plain static server is enough.
