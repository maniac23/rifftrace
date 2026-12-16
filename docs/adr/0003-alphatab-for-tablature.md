# Render tablature with alphaTab and edit through the inspector

RiffTrace uses alphaTab 1.9.0 for guitar tablature rendering, synthesized playback, cursor sync, MusicXML/alphaTex loading, Guitar Pro 7 export (`Gp7Exporter`), and print-optimized rendering. Notes are edited through RiffTrace's own inspector and note list by modifying the project model and regenerating alphaTex/score data; alphaTab is not used as an inline WYSIWYG tab editor.

**Considered Options**: VexFlow 5.11 (MIT) with Tone.js 15 gives fully custom SVG note editing but requires building engraving layout, playback, and cursor behavior ourselves. We chose alphaTab for faster MVP delivery and built-in synth/GP7 export, accepting its MPL-2.0 license and inspector-based editing model. If direct inline tab manipulation becomes a hard requirement, this decision should be revisited.
