# Symulator Riftbound

Fanowski symulator gry karcianej Riftbound do użytku prywatnego. Otwórz stronę GitHub Pages (albo `index.html`) w przeglądarce, na komputerze lub telefonie. Na iPhonie i Androidzie użyj „Dodaj do ekranu głównego”, żeby grać na pełnym ekranie.

## Co działa
- **Gra z botem** prawdziwymi kartami z riftbound.gg (ponad 1000 kart, 58 legend). Wybierasz legendę, a aplikacja buduje legalną talię. Możesz też wkleić własną talię jako JSON.
- **Pojedynek 1v1 do 8 punktów**: runy (Energia i Moc), jednostki, pola bitwy, Conquer i Hold, starcia z Akcjami i Reakcjami, walka, mulligan, Burn Out.
- **Oficjalne grafiki kart** wczytywane z serwera riftbound.gg, z grafiką zastępczą, gdy obrazek się nie wczyta.
- **Bot kontra bot**: setki partii w kilka sekund, procent wygranych, długość partii, statystyki punktów.
- Animacje: wejście jednostek, ruch, obrażenia, śmierć, walka, baner tury, podgląd karty zagranej przez bota.

## Ograniczenia
Silnik rozumie tekst części kart: słowa kluczowe (Accelerate, Assault, Shield, Tank, Temporary, Action, Reaction) i najczęstsze efekty (obrażenia, zabicie, ogłuszenie, dobieranie, buff, +/− Might, żetony, powrót do ręki, wyzwalacze zagrania, Deathknell, Conquer, Hold, ataku i obrony). Resztę tekstu pomija, a podgląd karty mówi, co dokładnie. Zdolności legend i pól bitwy nie są jeszcze zautomatyzowane. Zasady zgadnięte przy budowie są opisane w zakładce „Jak grać” i w `source/README.md`.

## Kod
- `index.html`: zbudowana aplikacja (jeden plik).
- `source/web/`: silnik gry w JavaScript (`engine.js`), interfejs (`app.template.html`) i skrypty budowania (`build.py`, `build_site.py`).
- `source/riftbound_sim/`: pierwsza wersja silnika w Pythonie z symulacją z linii poleceń.
- `source/data/real_pool.json`: dane kart.

Budowanie: `python3 source/web/build_site.py`, potem skopiuj zawartość `source/site/` do katalogu głównego.

Riftbound, nazwy kart, teksty i grafiki należą do Riot Games. Dane kart pochodzą z riftbound.gg. Grafiki są wczytywane z ich serwera i nie są przechowywane w tym repozytorium.
