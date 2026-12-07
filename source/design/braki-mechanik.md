# Mechaniki Riftbound: co silnik obsługuje, a czego brakuje

Stan na 2026-12-07. Źródła: oficjalne Core Rules (wersja 2026-07-16, rozdziały 400–832) oraz nowe słowa kluczowe z Radiance (Deploy 830, Disarm 831, Show Off 832, według shonentcg.com). Osobnego oficjalnego dokumentu Q&A nie znalazłem. Rozstrzygnięcia z przykładów w zasadach są wpisane w komentarze w `web/engine.js`.

Pełne pokrycie tekstu kart (jednostki, czary, ekwipunek): **941 z 941** (wszystkie czary, jednostki i ekwipunek). Od pakietu 9 karty z nietypowym tekstem mają ręcznie napisane skrypty w `web/scripts.js`.

Legendy: **58 z 58** mają pełne skrypty (sekcja „legends” w `web/scripts.js`). Działają ich wyzwalacze (Conquer/Hold legendy, atak na twoje pole, wybór jednostki, Mighty, ogłuszenie, wygnanie, śmierć wroga, recykling runy, zagranie spoza ręki), zdolności z {T}, Empower legendy oraz stałe efekty (aury, tańsze karty, jednostki wchodzące gotowe). Bot używa zdolności legend w fazie głównej i w starciu. Test scenariuszowy: 78 sprawdzeń, wszystkie przechodzą.

## Pakiet 1 (zrobione)

| Mechanika | Zasada | Jak działa w symulatorze |
|---|---|---|
| Zdolności aktywowane | 400s | Koszt {T}, Energia/Moc, „Kill this”, „Spend N XP”. Działa dla jednostek, ekwipunku i legendy. Zdolności z Action/Reaction można użyć też w starciu. Człowiek: menu kontekstowe lub podgląd karty. Bot: używa ich w fazie głównej i w starciu. |
| XP, Level N, Hunt X | 728 | Licznik XP widać w HUD. Linie Level dają Might i słowa kluczowe, a „I enter ready” działa przy zagraniu. Hunt daje XP przy Conquer i Hold. „Gain N XP” jest obsługiwane. |
| Legion | 813 | Efekt po „—” działa tylko wtedy, gdy w tej turze zagrałeś już inną kartę. |
| Repeat | 820 | Przy zagraniu pyta, czy dopłacić. Po dopłacie efekt czaru działa drugi raz. Bot dopłaca, gdy go stać. |
| Flow | 829 | Czar zagrywasz z cmentarza za koszt Flow, a potem idzie na wygnanie. Przycisk „Odrzucone” w HUD otwiera cmentarz. |
| Predict / Vision | 436 | Patrzysz na wierzch talii i sam wybierasz karty na spód. |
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

## Pakiet 2 (zrobione)

- **Wyzwalacze**: „When you play a spell/unit/card”, „When you play a card from face down”, „When I move”, „When I move to a battlefield”, „The first time I move each turn”, „When I conquer / hold / conquer or hold” (wcześniej działały tylko na polach bitwy), „When I become Empowered”, „When a friendly unit dies”, „When you play this” (ekwipunek).
- **Opcjonalne koszty dodatkowe** („You may pay X as an additional cost to play me”) z efektami „if you paid”. Człowiek dostaje pytanie, a bot płaci, gdy go stać.
- **Czasowe słowa kluczowe**: „Give a unit [Assault 2] / [Shield] / [Tank] / [Ganking] (this turn)”, także dla kilku jednostek, jednostek „here” i tagów („your Mechs”).
- **Aury**: „Other friendly units have +1 Might here”, „Your Mechs have [Disarm]”.
- **Zniżki**: „I cost N less”, także z Legion.
- **Efekty złożone** („discard 1, then draw 1”, „ready me and give me +1 Might”) są czytane w całości. Wcześniej silnik brał tylko pierwszy pasujący kawałek.
- **Nowe efekty**: nazwane żetony (liczba, „ready”, „here”, słowo kluczowe), „score 1 point”, „kill a gear”, „return a unit/spell/gear from your trash to your hand”, „deal N to up to two/three units”, „ready me”, „buff me”.
- **Bot**: atakuje jednostkami z Ganking z pola na pole, jeśli pole zostaje obsadzone.

## Pakiet 3 (zrobione)

- **Deploy** (830): ekwipunek zagrywasz na wybrane pole bitwy i tam zostaje. Działają jego aury „Friendly units here have…”, efekty przy zagraniu (cel na tym polu) oraz „when you conquer/hold here”. Ginie, gdy przeciwnik utrzyma pole.
- **Ruch do bazy**: „Move an enemy unit”: wybierasz bazę albo pole bitwy. Działa też „Move up to N friendly units to base” i „Move a unit from a battlefield to its base”.

## Pakiet 4 (zrobione)

- **„Choose one —”**: tryb wybierasz przy zagraniu, a cele zależą od trybu. Bot wybiera najlepszy.
- **„Move a friendly unit (and ready it)”**: wybierasz jednostkę i pole. Ruch z efektu nie wyczerpuje jednostki. Wejście na pole wroga zaczyna walkę, a na puste pole przejmuje je. Walka ma zwykłe starcie z odpowiedziami. Ruch w trakcie starcia odkłada walkę do jego końca (pole jest wtedy sporne).
- **„You may pay X to Y” oraz „You may pay X. If you do, Y”** w trakcie efektu, a także „As you play me, you may pay X as an additional cost. If you do, Y”. Człowiek dostaje okienko z pytaniem, a bot płaci, gdy efekt się opłaca.

## Pakiet 5 (zrobione)

- **Warunki**: „If <warunek>, <efekt>”, „I enter ready if …”, „I have +N Might while …” / „While …, I have +N Might”, „This costs N less if …”. Obsługiwane warunki:
  - „you control a/another <tag>”, „no other units”, „another unit”;
  - N jednostek w bazie, N ekwipunku, najwyżej N kart w ręce, N run;
  - „a (friendly/enemy) unit died this turn”, „it's (not) your turn”;
  - „I'm buffed”, „I'm at a battlefield”, „there's a stunned enemy unit”, „you control a facedown card”, „an enemy unit is alone”.

## Pakiet 6 (zrobione): bez uproszczeń

Silnik jest teraz asynchroniczny i może w trakcie efektu zatrzymać się i zapytać gracza. Usunięte uproszczenia:
- Predict/Vision: sam wybierasz karty na spód.
- „Move an enemy unit”: wybór miejsca, w tym pola bitwy (wtedy walka).
- Walka po ruchu z efektu ma zwykłe starcie. Ruch w trakcie starcia czeka z walką do końca starcia.
- Cele efektów wyzwalanych, efektów „here” i „up to N” wybierasz sam. Wcześniej wybierał je silnik.
- Pytania o dopłatę są w arkuszu gry, a nie w okienku przeglądarki.

## Pakiet 7 (zrobione): stos, kontry, pula run

- **Stos i odpowiedzi** (330s): każdy zagrany czar i każda zdolność (poza Add) czeka na odpowiedź przeciwnika. Przeciwnik może odpowiedzieć Reakcją, a jej odpowiedź otwiera kolejne okno, więc ostatnia zagrana karta rozpatruje się pierwsza. Działa w turze głównej i w starciu. Człowiek dostaje pasek „Bot rzuca X. Odpowiedz Reakcją albo pasuj”.
- **Kontry**: „Counter a spell” z ograniczeniami kosztu (Defy, Hush), „unless its controller pays N” (Hard Bargain, przeciwnik decyduje, czy płaci), „that chooses a friendly unit” (Not So Fast), „if an opponent has played another spell this turn”, powrót na rękę (Abandon), zakaz czarów do końca tury (Lilting Lullaby), „This can't be countered”, tryb kontry w „Choose one”. Kontry da się zagrać tylko wtedy, gdy na stosie jest czar przeciwnika. Bot kontruje czary za 3+ albo takie, które celują w jego jednostki.
- **Pula run i [Add]**: Energia i Moc z Add trafiają do puli, są wydawane przed runami i przepadają na koniec tury. Ograniczenia „Spend this Energy only …” / „Use only to play …” są pilnowane. Darmowe źródła „{T}: [Add]” (Seale, Energy Conduit, legendy) płacą same, gdy brakuje run. Pula jest widoczna przy runach w HUD.
- **Burn N**: wierzch talii idzie na cmentarz, przy pustej talii następuje wypalenie (431). „Choose a player / an opponent. They burn N” pyta, kto pali.
- **Show Off** (832): przy zagraniu możesz pokazać pasującą kartę z ręki. Wtedy działają „if you showed off” i „I enter ready if you showed off”.
- Drobne: Legion w zdolnościach aktywowanych, „This enters exhausted” dla ekwipunku.

## Pakiet 8 (zrobione): legendy, pola bitwy, żetony Gold

- **Wyzwalacze legend i pól bitwy**: zdolności „When you …” legendy i kontrolowanych pól bitwy działają (wcześniej tylko {T}). Nowe wyzwalacze: „At the start of your Beginning Phase”, „At the end of your turn”, „When I win a combat”, „When you win a combat (here)”.
- **Żetony Gold** („play a Gold gear token exhausted”, także dla przeciwnika): ekwipunek „Kill this, {T}: [Reaction] — [Add] {Rainbow}”. Płaci sam, gdy brakuje run.
- **Zagranie na otwarte pole / pole wroga** („You may play me to an open / occupied enemy battlefield”): jednostka od razu zdobywa pole albo zaczyna walkę. Bot też z tego korzysta.
- **„If …, deal N (to it) instead”**, „Ready N runes”, „-N Might, to a minimum of N”, „Its controller draws N”, „Use this ability only while I'm at a battlefield”.

## Braki (kolejne pakiety)

Liczba w nawiasie to liczba kart, którym ten fragment tekstu blokuje pełne pokrycie.

1. **Rzadsze wyzwalacze**: stun, obrażenia, wygrana walka, „become ready/exhausted”, dobieranie, odrzucanie, wydanie XP, Beginning Phase.
2. **Rzadsze warunki i „instead”**: „if I'm Empowered, deal 2 instead”, „for each…”, warunki o wydanej energii lub zagranych kartach, nadmiarowe obrażenia.
3. **Inne „you may … If you do”**: kill/discard/spend a buff jako koszt, „Otherwise”.
4. **Wybory**: „Choose a/an…” z kilkoma celami, „Choose two”, tryby z nieobsługiwanymi opcjami (np. „Return a friendly unit”), podział obrażeń.
5. **Ruch na wybrane pole**: „move a friendly unit (to a battlefield)”, ruch wroga na inne pole niż baza. Wymaga obsługi walki w trakcie efektu.
6. **Resztki Deploy**: przenoszenie ekwipunku Deploy (Command: Attack), Bomby, Jarvan IV, „return this to its owner's hand”.
8. **Złożone modyfikacje kosztu**: „for each…”, „to a minimum of…”, zniżki dla innych kart.
9. **Aury z warunkiem** („while I'm at a battlefield…”) i Vision nadane aurą.
10. **Rzadkie kontry**: Riposte, Repulse, Rebuttal (przejęcie czaru), Mel (zdolności nie do skontrowania).
11. **Add z kosztem zmiennym** („Pay any amount of Energy to Add …”), Add opóźnione („at the start of your next Main Phase”).
12. **Statyczne zdolności legend i pól bitwy** (zmiany kosztów, limity, „units here have …”). Wyzwalacze już działają.
13. Drobne: „Give a unit [Assault N]” w czarach, „Look at / reveal”, „Banish”, „Recycle”, tokeny z nazwą (Mech, Sand Soldier), odwracanie Empowered.
