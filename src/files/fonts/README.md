# Inter, for PDF files

The PDF format needs the typeface as TrueType files inside each document, so
that names with accents print correctly on every computer. These are the
regular and bold weights of [Inter](https://github.com/rsms/inter) 4.001, taken
from the npm package `@expo-google-fonts/inter` 0.4.3 and cut down to Latin
(with Vietnamese), Greek and Cyrillic letters, punctuation and a few signs. The
license is in `OFL.txt` (SIL Open Font License 1.1).

Made with fonttools:

```
pyftsubset Inter_400Regular.ttf --output-file=Inter-Regular.ttf \
  --unicodes="U+0020-007E,U+00A0-024F,U+0259,U+0300-0304,U+0306-030C,U+0327-0328,U+0384-03CE,U+0400-045F,U+0490-0491,U+1E00-1EFF,U+2010-2015,U+2018-201E,U+2020-2022,U+2026,U+202F,U+2030,U+2032-2033,U+2039-203A,U+20AC,U+2116,U+2122,U+2190-2193,U+2212,U+2260,U+2264-2265,U+25CF" \
  --layout-features='' --no-hinting --desubroutinize --name-IDs='0,1,2,3,4,5,6,13,14' \
  --drop-tables+=GDEF,GPOS,GSUB,STAT,gasp
```

and the same for `Inter_700Bold.ttf`.
