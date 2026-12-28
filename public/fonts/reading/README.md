# PI-YUN reading fonts

The optional interface fonts are locally served WOFF2 subsets of the regular weights listed below. They keep the SIL Open Font License 1.1. Each subset has its own PI-YUN family and PostScript names. The picker names the original designs.

| Original design | Upstream source | License distributed here |
| --- | --- | --- |
| Adobe Source Han Serif CN 2.003 | [SourceHanSerifCN-Regular.otf](https://github.com/adobe-fonts/source-han-serif/blob/release/SubsetOTF/CN/SourceHanSerifCN-Regular.otf) | [serif-OFL.txt](serif-OFL.txt) |
| LXGW WenKai 1.531 | [LXGWWenKai-Regular.ttf](https://github.com/lxgw/LxgwWenKai/blob/main/fonts/TTF/LXGWWenKai-Regular.ttf) | [wenkai-OFL.txt](wenkai-OFL.txt) |

Each design has a small sample file for the picker. The Latin file and numbered Chinese UI files share a CSS family. Text and Rare are fallback families covering the remaining first and second levels of GB 2312 Han characters. Unicode ranges within each family let the browser load individual files on demand. An installed family with the original name takes priority. Other characters fall back to the system stack.

## Rebuilding

Only asset maintainers need Python, fontTools with WOFF support, and Brotli. The application ships the generated files. Place the two original fonts and their license files under the names above in a local directory. Run `python scripts/subset-reading-fonts.py <source-directory>` from the repository root. The script reads the simplified and traditional Chinese message files to define UI coverage. Commit the generated WOFF2 files together with [the matching stylesheet](../../../app/reading-fonts.css).

Source checksums (SHA-256) for this revision

- `SourceHanSerifCN-Regular.otf` — `3754ea669c530e2473354f8f6d9f79680a44d7e26ec7d00eeabee4a7e0753c5d`
- `LXGWWenKai-Regular.ttf` — `9fe0868ce1910bfab748506c4d01015f257a1bcbc4ef08658b1744a6548ddc90`
