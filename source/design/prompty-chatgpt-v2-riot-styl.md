# Styl Riftbound / Runeterra: prompty do ChatGPT (runda 2)

Cel: symulator ma wyglądać jak karty Riftbound i interfejs Legends of Runeterra / klienta League of Legends, a przy tym zostać czytelny. Grafiki mają naśladować styl, ale bez logotypów Riot, bez napisów i bez postaci.

## Krok 0: referencje do załączenia w ChatGPT

Na początku rozmowy z ChatGPT wklej poniższy tekst i dołącz obrazki z listy pod nim. W tej samej rozmowie generuj potem wszystkie assety, żeby styl był spójny.

```
I am building a fan-made, non-commercial simulator UI for the Riftbound trading card game. I will attach reference images. Study their visual language only: the gold "hextech" metalwork, thin bevelled gold lines, angular corner brackets, dark blue-teal enamel panels, gem sockets, the way frames are layered. Do NOT copy any logo, text, character or exact layout. Every asset you make for me must have no text, no letters, no logos and no characters, so I can put my own text on top in code. Keep a consistent palette across all assets: deep navy #0a1428 and #091428, hextech gold #c8aa6e / #785a28 / #f0e6d2, cyan-blue magic #0ac8b9 / #0397ab.
```

Co załączyć (zapisz obrazek z przeglądarki i wrzuć do ChatGPT):

1. **Karty Riftbound**, czyli layout, który mamy naśladować. To skany kart z bazy, której już używamy:
   - Jednostka: https://static.dotgg.gg/riftbound/cards/OGN-056.webp
   - Zaklęcie: https://static.dotgg.gg/riftbound/cards/UNL-131.webp
   - Ekwipunek: https://static.dotgg.gg/riftbound/cards/SFD-169.webp
   - Legenda: https://static.dotgg.gg/riftbound/cards/OGN-255.webp
   - Pole bitwy: https://static.dotgg.gg/riftbound/cards/UNL-205.webp
2. **Legends of Runeterra.** Zrób własny zrzut ekranu planszy w trakcie gry: widać na nim okrągły przycisk tury, kryształy many i ramki portretów. Jeśli nie masz gry, wyszukaj w Google Grafice „Legends of Runeterra board UI” i zapisz jeden czytelny zrzut.
3. **Klient League of Legends.** Zrzut ekranu lobby albo profilu: złote cienkie ramki, przyciski „Play” i „Accept”, panele.
4. Ikony domen, których już używamy: https://wiki.leagueoflegends.com/en-us/Category:RB_icons (wystarczy jeden zrzut strony).

Zrzuty ekranu z gier są lepsze niż linki, bo ChatGPT często nie otwiera linków do obrazków.

## Czcionki (bez ChatGPT)

Gry Riot używają własnych krojów. W LoL i LoR są to **Beaufort for LOL** (nagłówki, nazwy kart) oraz **Spiegel** (tekst). Riftbound wygląda na tę samą rodzinę. Jeśli masz te pliki (.otf/.ttf/.woff2, na przykład z instalacji gry albo z oficjalnego pakietu), wrzuć je do wątku, a podepnę je bezpośrednio. Bez nich użyję najbliższych darmowych odpowiedników: obecnych Marcellus SC (styl Beaufort) i Barlow Semi Condensed (styl Spiegel), z poprawionymi wagami i odstępami.

---

## A. Ramka karty jednostki (najważniejsze)
**Rozmiar:** 744×1039 px, PNG z przezroczystym oknem na grafikę i przezroczystym tłem.
```
Using the attached Riftbound card scans as style reference, create an EMPTY card frame template, portrait 744x1039 PNG with real alpha. Layout from top to bottom: a fully transparent art window covering the top ~55% of the card; a slim ornate gold name banner across the bottom of the art window (empty, no text); below it a small centered type plaque (empty); then a light parchment-cream rules text box with soft rounded corners filling most of the lower part; a thin bevelled hextech-gold outer border with angular corner brackets around the whole card; rounded outer corners. Top-left corner: an empty circular gem socket for the cost. Bottom-right corner of the art window: an empty shield-shaped socket for the might value. No text, no numbers, no icons, no characters, no logos. Flat front view, crisp, high detail, symmetric where possible.
```

## B. Ramka zaklęcia
**Rozmiar:** 744×1039 px, PNG, przezroczyste okno i tło.
```
Same style and same layout as the unit frame you just made, but for a SPELL card: no might socket, the art window is framed by a pointed gothic-arch top edge, and the gold border has a subtle cyan magical inlay line. Keep the empty cost gem socket at top-left, empty name banner, empty type plaque, parchment text box. Transparent art window and background. No text, no logos. 744x1039 PNG with alpha.
```

## C. Ramka ekwipunku
**Rozmiar:** 744×1039 px, PNG.
```
Same style and layout as the unit frame, but for a GEAR / equipment card: heavier riveted gold-and-steel border with small bolt details, square-cut corners on the art window, no might socket. Transparent art window and background, empty name banner and type plaque, parchment text box. No text, no logos. 744x1039 PNG with alpha.
```

## D. Okrągły przycisk tury (jak w LoR)
**Rozmiar:** 512×512 px, PNG z przezroczystym tłem.
```
A large circular "end turn" button in the style of the attached Legends of Runeterra board screenshot: a round hextech-gold bezel with angular notches, a deep blue glassy center disc with a soft inner cyan glow, small ornamental spikes at the left and right. The center disc must stay empty and evenly lit so I can write text on it. Transparent background, front view, no text, no logos. 512x512 PNG with alpha.
```

## E. Ramka portretu gracza
**Rozmiar:** 512×512 px, PNG z przezroczystym środkiem.
```
A circular player portrait frame in Legends of Runeterra / League of Legends client style: thick hextech-gold ring with layered angular plates, a small empty banner plate at the bottom for a number, the inner circle fully transparent for an avatar. Transparent background. No text, no logos, no characters. 512x512 PNG with alpha.
```

## F. Kryształy punktów (pusty i pełny)
**Rozmiar:** 2 pliki po 128×128 px, PNG z przezroczystym tłem.
```
Two separate small UI icons in the style of Legends of Runeterra mana gems, 128x128 PNG each with transparent background: (1) an EMPTY victory point socket, dark faceted crystal in a thin gold hexagonal setting, unlit; (2) the same socket FILLED with a glowing bright gold-and-cyan crystal. Same size and framing in both so they can be swapped. No text.
```

## G. Plansza (tło stołu)
**Rozmiar:** 2560×1440 px, JPG.
```
Top-down game board for a card game, in the style of the attached Legends of Runeterra board: two player sides separated by a horizontal glowing band in the exact middle, carved dark stone and navy enamel surfaces, thin hextech-gold inlay lines framing two lanes, very subtle magical light. The central 70% must stay dark, calm and low-contrast so cards on top stay readable; decoration near the edges only. No cards, no characters, no text, no logos. 16:9, 2560x1440, even lighting, no perspective.
```

## H. Panel interfejsu (klient LoL)
**Rozmiar:** 1024×1024 px, PNG z przezroczystym środkiem.
```
A rectangular UI panel border in the style of the League of Legends client: a single thin bright gold line with a darker gold inner line, small angular hextech corner pieces, a tiny diamond accent in the middle of the top edge. All four corners identical. Transparent background and fully transparent center. Border about 3% of width, corners about 10%. No text. 1024x1024 PNG with alpha.
```

## I. Przycisk główny (klient LoL)
**Rozmiar:** 640×160 px, PNG z przezroczystym tłem.
```
A wide empty primary button in the style of the League of Legends client "Play" / "Accept" buttons: dark blue-teal glassy fill with a subtle inner glow, crisp bevelled gold border with angular cut corners, a faint shine line along the top. Transparent background, no text, front view. 640x160 PNG with alpha.
```

## J. Baner zwycięstwa i porażki
**Rozmiar:** 2 pliki po 1600×600 px, PNG z przezroczystym tłem.
```
Two wide end-of-game banners in Legends of Runeterra style, 1600x600 PNG each with transparent background, NO text: (1) VICTORY: radiant gold winged crest with laurel-like metal blades and a bright cyan gem in the center, light rays behind; (2) DEFEAT: the same crest shape but tarnished dark steel with a cracked dim red gem and smoke. A large empty plaque across the middle of each for my own text.
```

## K. Tło słowa kluczowego
**Rozmiar:** 400×96 px, PNG z przezroczystym tłem.
```
A small empty keyword tag in the style of Legends of Runeterra keyword pills: a horizontal capsule with dark navy fill, thin gold outline, a small empty round socket on the left for an icon. Transparent background, no text. 400x96 PNG with alpha.
```

---

**Kolejność:** A, D, G, E, F, H, I, potem reszta. Same A, D i G zmieniają wygląd najbardziej.

**Gdy coś nie wyjdzie:**
- Gdy pojawi się tekst, poproś: „Regenerate without any text or letters”.
- Gdy szachownica jest namalowana na obrazku: „Output as PNG with a real alpha channel, background fully transparent”.
- Gdy ChatGPT odmawia przez nazwę gry, zamień „in the style of Legends of Runeterra” na „in the style of the attached reference screenshot”.
