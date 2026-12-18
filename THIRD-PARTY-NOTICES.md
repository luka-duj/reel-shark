# Third-party notices

The TypeScript editing core, local browser editor, and initial tests originate in MakeMyClip Editor at commit `285876bdf8f98f7042201c271362476a91713bae`. The original MIT copyright and permission notice is preserved in [the MakeMyClip MIT notice](licenses/makemyclip-mit.txt). [Upstream source](https://github.com/MakeMyClip/editor/tree/285876bdf8f98f7042201c271362476a91713bae)

The short-candidate ranker adapts the candidate-window and overlap approach in Chopify at commit `9363aa42b447f098eb1be8fa46b80a3c9d8c7285`. Chopify is MIT-licensed, copyright © 2026 Mehbul Islam. Its notice is in [licenses/chopify-mit.txt](licenses/chopify-mit.txt). [Upstream ranker](https://github.com/mehbul/chopify/blob/9363aa42b447f098eb1be8fa46b80a3c9d8c7285/score_clips.py)

FFmpeg and ffprobe are external executables. Use the licensing and source information that accompanies the chosen build. [FFmpeg licensing](https://ffmpeg.org/legal.html) · [Gyan Windows builds](https://www.gyan.dev/ffmpeg/builds/)

Optional local inference uses MIT-licensed whisper.cpp, the MIT-licensed GGML Whisper weights, and the MIT-licensed YuNet model from OpenCV Zoo. OpenCV is installed separately. The Windows verification used whisper.cpp 1.8.2, `ggml-base-q5_1.bin` (SHA-256 `422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898`), and the March 2023 YuNet model (SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`). The OTIO file generator was tested with OpenTimelineIO 0.18.1. [Whisper.cpp](https://github.com/ggml-org/whisper.cpp) · [Whisper weights](https://huggingface.co/ggerganov/whisper.cpp) · [YuNet notice](https://huggingface.co/opencv/opencv_zoo/blob/39a1451/models/face_detection_yunet/LICENSE) · [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO)

## Interface fonts

ReelShark serves IBM Plex Sans Condensed (400, 500, 600) and IBM Plex Mono (400, 500) locally. The unmodified Latin WOFF2 files come from Fontsource 5.3.0. Copyright 2017 IBM Corp. The SIL Open Font License 1.1 applies to the [Sans Condensed](src/ui/web/public/fonts/ibm-plex-sans-condensed-LICENSE.txt) and [Mono](src/ui/web/public/fonts/ibm-plex-mono-LICENSE.txt) files. The build includes both notices.
