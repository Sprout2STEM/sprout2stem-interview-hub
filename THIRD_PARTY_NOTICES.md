# Third-party notices

Work by other people that is included in this repository, and the licences it came with. Packages installed by npm keep their own licences in `node_modules`.

## Sprout2STEM main website

The Hub's colours, block shapes, pixel sea (clouds, boat, fish, waves, seaweed) and clover logo come from the Sprout2STEM website by Aakshat Hariharan. They are used in `src/app/globals.css`, `src/components/sea/`, `src/app/icon.svg`, `src/app/favicon.ico` and `src/app/apple-icon.png`.

That site says its sea shapes were adapted from OpenKrillion, so both notices are kept here:

- Copyright (c) 2026 Aakshat Hariharan
- Copyright (c) 2026 OpenKrillion contributors

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## MediaPipe

`public/mediapipe/` holds MediaPipe's image segmenter (from the `@mediapipe/tasks-vision` package) and its selfie segmentation model, which blur the background in calls. They run in the visitor's own browser. Copyright Google LLC and the MediaPipe authors, Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0

## Fonts

Atkinson Hyperlegible (Braille Institute of America) and Pixelify Sans (The Pixelify Sans Project Authors) are fetched from Google Fonts when the site is built and served by the Hub itself. Both are under the SIL Open Font License 1.1: https://openfontlicense.org
