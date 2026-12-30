# Typefaces for PDF files, the catalog and its cover

The PDF format needs a typeface as TrueType files inside each document, so
that names with accents print correctly on every computer. The catalog, its
cover and the posters show the same files on the screen, so that a line ends
at the same word on the screen and on paper.

| Files | Typeface | Used for | From the npm package |
|---|---|---|---|
| `Inter-*` | [Inter](https://github.com/rsms/inter) 4.001 | reports, labels, posters, catalogs without serifs | `@expo-google-fonts/inter` 0.4.3 |
| `Tinos-*` | [Tinos](https://github.com/googlefonts/tinos), as wide as Times New Roman | catalogs | `@expo-google-fonts/tinos` 0.4.2 |
| `Fraunces-*` | [Fraunces](https://github.com/undercasetype/Fraunces) | covers | `@expo-google-fonts/fraunces` 0.4.3 |
| `Oswald-*` | [Oswald](https://github.com/googlefonts/OswaldFont) (Bold is its 600 weight) | covers | `@expo-google-fonts/oswald` 0.4.2 |
| `Caveat-*` | [Caveat](https://github.com/googlefonts/caveat) | covers | `@expo-google-fonts/caveat` 0.4.2 |

All are under the SIL Open Font License 1.1 (`OFL.txt`), without a reserved
font name, so they may be cut down. Inter and Tinos keep Latin (with
Vietnamese), Greek and Cyrillic letters, punctuation and a few signs; the
others keep Latin letters and punctuation. Before adding a typeface, look for
the words "Reserved Font Name" in its license: with them, a cut-down copy
would need another name.

Made with fonttools (Inter and Tinos):

```
pyftsubset Inter_400Regular.ttf --output-file=Inter-Regular.ttf \
  --unicodes="U+0020-007E,U+00A0-024F,U+0259,U+0300-0304,U+0306-030C,U+0327-0328,U+0384-03CE,U+0400-045F,U+0490-0491,U+1E00-1EFF,U+2010-2015,U+2018-201E,U+2020-2022,U+2026,U+202F,U+2030,U+2032-2033,U+2039-203A,U+20AC,U+2116,U+2122,U+2190-2193,U+2212,U+2260,U+2264-2265,U+25CF" \
  --layout-features='' --no-hinting --desubroutinize --name-IDs='0,1,2,3,4,5,6,13,14' \
  --drop-tables+=GDEF,GPOS,GSUB,STAT,gasp
```

and the others with
`--unicodes="U+0020-007E,U+00A0-017F,U+0218-021B,U+2010-2015,U+2018-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2212"`.
