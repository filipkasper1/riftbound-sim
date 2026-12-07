# Mechaniki Riftbound: co silnik obsługuje, a czego brakuje

Stan na 2026-12-07. Źródła: oficjalne Core Rules (wersja 2026-07-16, rozdziały 400–832) oraz nowe słowa kluczowe z Radiance (Deploy 830, Disarm 831, Show Off 832, według shonentcg.com). Osobnego oficjalnego dokumentu Q&A nie znalazłem. Rozstrzygnięcia z przykładów w zasadach są wpisane w komentarze w `web/engine.js`.

Pełne pokrycie tekstu kart (jednostki, czary, ekwipunek): **273 z 956**. Przed pakietem 1 było 223.

## Pakiet 1 (zrobione)

| Mechanika | Zasada | Jak działa w symulatorze |
|---|---|---|
| Zdolności aktywowane | 400s | Koszt {T}, Energia/Moc, „Kill this”, „Spend N XP”. Działa dla jednostek, ekwipunku i legendy. Zdolności z Action/Reaction można użyć też w starciu. Człowiek: menu kontekstowe lub podgląd karty. Bot: używa ich w fazie głównej i w starciu. |
| XP, Level N, Hunt X | 728 | Licznik XP widać w HUD. Linie Level dają Might i słowa kluczowe, a „I enter ready” działa przy zagraniu. Hunt daje XP przy Conquer i Hold. „Gain N XP” jest obsługiwane. |
| Legion | 813 | Efekt po „—” działa tylko wtedy, gdy w tej turze zagrałeś już inną kartę. |
| Repeat | 820 | Przy zagraniu pyta, czy dopłacić. Po dopłacie efekt czaru działa drugi raz. Bot dopłaca, gdy go stać. |
| Flow | 829 | Czar zagrywasz z cmentarza za koszt Flow, a potem idzie na wygnanie. Przycisk „Odrzucone” w HUD otwiera cmentarz. |
| Predict / Vision | 436 | Patrzysz na wierzch talii i odkładasz karty na spód. UPROSZCZENIE: wybór robi silnik i odkłada karty, których nie zagrasz wkrótce. |
| Ambush | 822 | W starciu jednostkę można zagrać jako Reaction na pole, na którym masz jednostki. Od razu bierze udział w walce. |
| Quick-Draw | 819 | Ekwipunek z Reaction. Przy zagraniu zakłada się na wskazaną jednostkę bez kosztu Equip. |
| Weaponmaster | 821 | Przy zagraniu wybierasz ekwipunek z bazy i płacisz jego Equip pomniejszone o 1 Moc. |
| Backline | 826 | Jednostka dostaje śmiertelne obrażenia jako ostatnia. |
| Disarm X | 831 | Przy ataku daje jednej wrogiej jednostce na tym polu -X Might. |
| Deflect | 812 | Wskazanie tej jednostki czarem lub zdolnością kosztuje 1 Moc więcej. Bez tej Mocy nie da się jej wskazać. |
| Unique | — | Limit 1 kopii w talii. |
| Hidden | 811 | Przy zagraniu z ukrycia sam wybierasz cel na tym polu. Wcześniej cel wybierał się automatycznie. |
| Ruch do bazy | — | „Move a unit … to its base” działa jak Recall. |

Wcześniej obsługiwane: Accelerate, Action/Reaction, Assault, Shield, Tank, Ganking (ruch z pola na pole, teraz także z Empowered i Level), Temporary, Deathknell, Equip, Empower/Empowered, obowiązkowe koszty dodatkowe, „play me to a battlefield”, „here”.

## Braki (kolejne pakiety)

Liczba w nawiasie to liczba kart, którym ten fragment tekstu blokuje pełne pokrycie.

1. **Ogólny system wyzwalaczy**: „When you…” (48), „When I…” (30), „When a…”, „The first time…”. Potrzebne są zdarzenia: zagranie karty, ruch, stun, obrażenia, śmierć, wygrana walka, Empower i dobieranie.
2. **Efekty z warunkiem**: „If you…” (41), „If it's…”, „While I'm…” (14), „if you've…”.
3. **Koszty opcjonalne** „You may pay … as an additional cost” i efekty „if you paid” (część z 61 „you may”).
4. **Wybory**: „Choose a/an…” (56), „Choose one” (8), podział obrażeń, „up to N units”.
5. **Ruch**: „move a unit/an enemy unit” na inne pole (17). Bot nie robi jeszcze ruchów Ganking.
6. **Deploy** (15 kart, 830): ekwipunek na polu bitwy i pasywne efekty „units here have”.
7. **Show Off** (6 kart, 832).
8. **Modyfikacje kosztu**: „I cost N less” (12).
9. **Aury**: „Other friendly units have…”, „Friendly units have…”, „Your Mechs have…” (15+).
10. **Kontrczary i stos** (7): reakcje poza starciem.
11. **Burn X i Add**: Burn nie jest opisany w zasadach 2026-07-16, a Add wymaga puli zasobów.
12. **Pasywne zdolności legend i pól bitwy**: działają tylko ich zdolności {T}.
13. Drobne: „Give a unit [Assault N]” w czarach, „Look at / reveal”, „Banish”, „Recycle”, tokeny z nazwą (Mech, Sand Soldier), odwracanie Empowered.
