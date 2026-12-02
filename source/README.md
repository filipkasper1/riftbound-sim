# Symulator Riftbound (wersja 1)

Automatyczny symulator pojedynków 1v1 (Duel) w karcianej grze Riftbound. Dwaj boty
rozgrywają pełne partie, a na końcu dostajesz podsumowanie wyników. Działa z
dowolną pulą kart (format API Riftcodex albo własny JSON) i z dowolnymi legalnymi taliami.

Wymagania: Python 3.10+, bez dodatkowych bibliotek.

## Szybki start

```bash
# 200 partii dwóch losowych, legalnych talii z przykładowej puli
python -m riftbound_sim --pool data/sample_pool.json --random-decks --games 200

# konkretne talie + zapis partii krok po kroku
python -m riftbound_sim --pool data/sample_pool.json \
    --deck decks/ember_sample.json --deck decks/tide_sample.json --games 1000 --log

# bot heurystyczny kontra losowy
python -m riftbound_sim --pool data/sample_pool.json --random-decks --agents greedy random

# testy
python -m unittest discover -s tests
```

## Prawdziwe karty

`data/sample_pool.json` to **wymyślone karty zastępcze**, tylko do testowania silnika.
Prawdziwą listę kart pobierasz z publicznego API Riftcodex:

```bash
python tools/fetch_riftcodex.py data/riftcodex_cards.json
python -m riftbound_sim --pool data/riftcodex_cards.json --random-decks
python tools/export_random_decks.py data/riftcodex_cards.json decks 10   # szablony talii
```

## Format talii

```json
{
  "name": "Moja talia",
  "legend": "Jinx - Loose Cannon",
  "champion": "Jinx - Rebel",
  "main": {"Nazwa karty": 3, "Inna karta": 2},
  "runes": {"Fury Rune": 6, "Chaos Rune": 6},
  "battlefields": ["Pole 1", "Pole 2", "Pole 3"]
}
```

Sprawdzana legalność: 1 legenda, wybrany bohater pasujący do legendy, min. 40 kart
w talii głównej (z bohaterem), maks. 3 kopie nazwy, maks. 3 karty sygnaturowe tego
samego bohatera, karty w domenach legendy, dokładnie 12 run, 3 różne pola bitwy.

## Co jest zaimplementowane

- Przygotowanie: 4 karty na rękę, mulligan do 2 kart, po jednym polu bitwy od gracza.
- Tura: Awaken → Beginning (punkty Hold) → Channel 2 run (+1 dla drugiego gracza w 1. turze) → Draw → Main → End.
- Runy: wyczerpanie = 1 Energy, odesłanie na spód talii run = 1 Power w domenie runy.
- Jednostki wchodzą wyczerpane (Accelerate = wchodzą gotowe), ruch z bazy na pole bitwy.
- Starcie (showdown) z czarami Action/Reaction, walka z jednoczesnymi obrażeniami, Tank najpierw, Assault/Shield.
- Punkty: Conquer i Hold (każde pole raz na turę na gracza), ograniczenie „ostatniego punktu”, wygrana przy 8 pkt i przewadze, Burn Out.
- Słowa kluczowe: Accelerate, Assault N, Shield N, Tank, Temporary, Deathknell; efekty: obrażenia, zabicie, ogłuszenie, dobranie, buff, +Might do końca tury, kanałowanie run, żetony, cofnięcie do ręki/bazy, ekwipunek „+N might”.
- Tekst kart, którego silnik nie rozumie, jest pomijany i wypisywany w podsumowaniu.

## Zgadywane zasady (do potwierdzenia)

W kodzie oznaczone `RULE GUESS` (`grep -n "RULE GUESS" riftbound_sim/*.py`):

1. Wybór pola bitwy w Duel: losowe z 3 pól gracza (źródła się różnią: losowo vs tajny wybór).
2. Mulligan: odłożone karty idą na spód talii po dobraniu zastępczych.
3. Burn Out: talia z odrzuconych zostaje przetasowana jako nowa talia, przeciwnik dostaje 1 pkt; pusta talia i pusty trash = przegrana.
4. Ta sama runa może dać Energy (wyczerpanie) i potem Power (odesłanie).
5. Accelerate kosztuje dodatkowo 1 Energy + 1 Power.
6. Gdy obie strony przeżyją walkę, atakujący wracają do bazy.
7. Starcie na pustym polu jest pomijane (brak reakcji obrońcy).
8. Ekwipunek przypina się od razu i za darmo do wybranej jednostki.
9. Runy z efektów kart wchodzą wyczerpane.

## Czego jeszcze nie ma

Zdolności legend i pól bitwy (poza prostymi wzorcami), Hidden, Ganking (ruch między polami),
Deflect, Legion, Vision, łańcuch reakcji na zagranie jednostki, tryby wieloosobowe.
