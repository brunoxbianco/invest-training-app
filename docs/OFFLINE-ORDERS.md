# Zlecenia, gdy aplikacja nie działa — projekt

Stan na 2026-12-23. **Odtwarzanie jest zaimplementowane** (`apps/api/src/engine/catch-up.ts`, `replay-rules.ts`, `fill.ts`), z decyzjami według rekomendacji. Poniżej pierwotny projekt; numery linii dotyczą kodu sprzed implementacji.

Różnice względem projektu:

- Próg luki to 5 minut czasu sesji (nie 2).
- Jedna dokładność świec na całą lukę, dobrana do jej początku (1m do 28 dni, 5m do 58, 1h do 728), bez łączenia interwałów.
- Ponowienia po 5 s, 30 s i 2 min. Po nich wszystkie zlecenia portfela z luką trafiają „do decyzji”.
- Nie zrobione: usługa systemd i dzienna historia portfela z przerwy.

## Rekomendacja

Twój pomysł jest dobry: **odtworzyć lukę na świecach historycznych, po kolei w czasie, w tle, z blokadą zleceń**. Trzy poprawki:

1. Start odtwarzania to nie „ostatnie logowanie”, tylko zapisany przy każdym zleceniu znacznik **`checked_until`** („do tej chwili na pewno sprawdzone”). To obsługuje tak samo zamknięcie aplikacji, awarię, uśpienie laptopa i brak sieci.
2. Blokować trzeba **cały portfel** z luką (także składanie nowych zleceń), bo nie wiadomo jeszcze, ile jest gotówki i akcji.
3. Blokada musi obejmować też **pętlę na żywo**. Dziś po starcie pętla (`app.ts:80`) po 5 s wygasiłaby zlecenie `DAY` (`order-matcher.ts:314`) albo wykonała je po cenie bieżącej.

Dodatkowo (tanio): usługa systemd użytkownika z samym API, żeby luki były rzadkie.

Ceny będą przybliżeniem z OHLC, nie zapisem tego, co giełda faktycznie by zrobiła.

## Dane historyczne — sprawdzone

Finnhub na Twoim kluczu: `/quote` działa, a `/stock/candle` (1 min i 1 dzień) oraz `/forex/candle` zwracają **403**. Zostaje Yahoo (`/v8/finance/chart`), już używane w `yahoo.provider.ts`.

| Interwał | Jak daleko wstecz (AAPL i `PLN=X`/`USDPLN=X`) |
|---|---|
| 1m | 30 dni, maks. 8 dni na zapytanie |
| 5m | 60 dni |
| 1h | 730 dni |
| 1d | co najmniej 5 lat |

- Pola: `open, high, low, close, volume`; dla dziennych także `adjclose`; `events=div,splits`. Akcje: czas w UTC, świece 1h od 9:30 ET. FX ma `volume=0`.
- `includePrePost=true` daje świece 4:00–20:00 ET (poza sesją często z `volume=0`).
- Opóźnienie ostatniej świecy ok. 10 s (AAPL, po sesji) i kilka sekund (FX). W trakcie sesji regularnej nie mierzyłem.
- **Pułapka:** zapytanie o sam 4 grudnia zwróciło na końcu dodatkową „świecę” z 23 grudnia (bieżąca cena). Trzeba odrzucać wszystko spoza `[od, do)`.
- **Pułapka:** w danych FX jest dużo `null` (np. koniec doby).
- **Splity:** ceny historyczne są przeliczone po splicie (NFLX 10:1 — brak skoku w danych). Dywidendy nie są odjęte od `close`.
- `BRK.B` daje 404, `BRK-B` działa — symbole z kropką trzeba tłumaczyć.
- API jest nieoficjalne: limity zapytań i trwałość są nieznane.

## Reguła ceny

Świeca się liczy, gdy zaczyna się po `checked_until`, przed wygaśnięciem zlecenia i jest zamknięta. Tak jak na żywo: tylko sesja regularna; pre/post tylko przy `allowExtendedHours`; przy wyłączonym `enforceMarketHours` wszystkie dostępne.

`O/H/L/C` — świeca, `L*` — limit, `S` — stop. Kupno:

| Typ | Warunek → cena |
|---|---|
| MARKET | pierwsza kwalifikująca się świeca → `O` |
| LIMIT | `O ≤ L*` → `O` (luka); inaczej `L ≤ L*` → `L*` |
| STOP | `O ≥ S` → `O` (poślizg przy luce); inaczej `H ≥ S` → `S` |
| STOP_LIMIT, `O ≥ S` | uzbrojony na otwarciu; dalej jak LIMIT |
| STOP_LIMIT, `O < S ≤ H`, `S ≤ L*` | wykonanie po `S` (kolejność pewna) |
| STOP_LIMIT, `O < S ≤ H`, `S > L*` | `C ≤ L*` → `L*`; inaczej tylko uzbrojenie, limit od następnej świecy |

Sprzedaż to lustro (`≥` ↔ `≤`, `H` ↔ `L`).

- Ostatni wiersz: nie wiadomo, czy dołek był przed przebiciem stopu, czy po nim. Wybór ostrożny — nie wykonujemy, jeśli nie ma pewności.
- STOP wewnątrz świecy po `S` jest lekko optymistyczny (na żywo dostałbyś pierwszą cenę za stopem).
- Dotknięcie limitu knotem = wykonanie, choć na prawdziwej giełdzie nie zawsze.
- Uzbrojenie zapisujemy w istniejącym `stopTriggeredAt`, z czasem świecy.

## Odtwarzanie w czasie

Osobno dla każdego portfela (nie dzielą gotówki):

1. Pobierz świece wszystkich potrzebnych symboli i kursów (poza kolejką silnika).
2. Ułóż je na wspólnej osi czasu. Przy tym samym czasie najpierw wykonania na otwarciu, potem wewnątrz świecy, w obu grupach wg `createdAt` rosnąco. (Pętla na żywo bierze dziś najnowsze najpierw, `order-matcher.ts:629` — warto ujednolicić.)
3. Każde wykonanie przechodzi przez tę samą funkcję co na żywo: kontrola gotówki/akcji (`REJECTED` jak dziś), prowizja i spread przez `calculateOrderExecutionAmounts`, zapis `db.batch`. `executedAt`/`filledAt` = czas świecy, `dataSource = 'yahoo_replay'`.
4. `DAY`: świece tylko przed `getDayOrderExpiryMs`; `EXPIRED` dopiero, gdy dane **faktycznie pokryły** okres do wygaśnięcia.
5. Kurs FX: z tej samej minuty (albo ostatni niepusty, maks. 1 h wstecz). Bez kursu nie ma wykonania.
6. Prowizje, spread i godziny sesji: ustawienia z chwili startu odtwarzania (zmiany w tym czasie zablokowane).

Interwał: najdrobniejszy dostępny (1m do 29 dni, 5m do 59, 1h do 729). Starszy fragment grubiej, nowszy drobniej. Przy 1h mniej dokładne są STOP_LIMIT i moment wygaśnięcia w dni ze skróconą sesją.

Ograniczenia: dywidendy nie są księgowane. **Split** w okresie od złożenia zlecenia: nie wykonujemy, zlecenie idzie „do decyzji” (limit jest w starej skali, świece w nowej). Istniejące pozycje po splicie są błędne już dziś — osobny temat.

## Znacznik `checked_until`

- Nowe zlecenie: `createdAt`.
- Pętla na żywo przesuwa go na „teraz”, gdy faktycznie oceniła zlecenie na świeżej cenie **albo** rynek był zamknięty. Brak ceny lub `STALE_QUOTE` = nie przesuwa.
- **Luka** = od `checked_until` do teraz minęły ponad 2 minuty czasu *sesji*. Weekend i noc się nie liczą.
- Sprawdzenie luki to pierwszy krok w `tryExecuteOrder`, przed wygaśnięciem i ceną. Ten sam kod działa po starcie, po wybudzeniu i po powrocie sieci.
- Odtwarzanie przesuwa znacznik w tym samym `db.batch` co wykonanie. Ponowne uruchomienie po awarii jest bezpieczne: wykonane zlecenie nie jest już aktywne.
- Zlecenia istniejące przy wdrożeniu: `checked_until = teraz` (bez wykonań wstecz).

## Brak danych

| Sytuacja | Zachowanie |
|---|---|
| Sieć, błąd, 429, timeout | ponowienia (np. 5 s, 30 s, 2 min), potem „do decyzji” |
| Pusto w okresie, w którym była sesja | jak błąd; znacznik stoi |
| Brakuje jednego symbolu lub kursu | cały portfel odtwarzany tylko do tego miejsca (chronologia) |
| Luka > 730 dni, split, delisting | od razu „do decyzji” |

`fetchCandles` zwraca dziś `[]` przy błędzie HTTP, więc potrzebna jest nowa metoda, która rozróżnia błąd od braku notowań.

## Start i blokady

API startuje od razu; pierwszy tick rusza bez czekania 5 s i nie blokuje `listen`. Nie ma nowego statusu zlecenia — odpowiedź dostaje pole wyliczane `replay`:

| `replay` | Znaczenie | Anuluj | Wykonanie na żywo |
|---|---|---|---|
| `catching_up` | trwa sprawdzanie | 409 `ERR_ORDER_CATCHING_UP` | nie |
| `needs_review` | nie da się ustalić | tak | nie |
| `null` | normalne | tak | tak |

- W portfelu z `catching_up`: nowe zlecenie i usunięcie portfela → 409; żadnych wykonań na żywo; zmiana ustawień → 409; nie zapisujemy snapshotów (`app.ts:160`).
- `needs_review`: Ty wybierasz „spróbuj ponownie”, „anuluj” albo „działaj od teraz” (znacznik = teraz, luka uznana za bez wykonania). Zlecenie nadal rezerwuje gotówkę/akcje.
- **Nic nie zostaje zablokowane na zawsze:** `catching_up` żyje tylko w pamięci, ma limit czasu (np. 2 min na próbę) i po wyczerpaniu prób przechodzi w `needs_review`. Restart liczy stan od nowa. Trwały jest tylko powód (`replay_issue`).
- Pobieranie danych odbywa się poza `runExclusive` (`order-matcher.ts:92`); samo zastosowanie wyniku w jednym slocie kolejki, z ponownym odczytem statusów.

**UI:** baner „Sprawdzam zlecenia z czasu nieobecności”, znacznik przy zleceniu, wyłączone „Anuluj” i formularz zlecenia, odpytywanie co 2 s zamiast 15. Po zakończeniu raport: co wykonano (cena, godzina), co wygasło, co wymaga decyzji. Transakcje z odtworzenia mają oznaczenie.

## Historia portfela w luce

Warto, ale na końcu: po odtworzeniu dopisać do `portfolio_snapshots` **jeden punkt na dzień sesyjny** (stan gotówki i pozycji z tego dnia × ceny i kursy zamknięcia). Bez punktów godzinowych. Obejmuje też portfele bez zleceń, ale z pozycjami.

## Alternatywy

| Wariant | Plus | Minus |
|---|---|---|
| Odtwarzanie (ten projekt) | działa też po wyłączeniu komputera | przybliżone ceny, zależność od Yahoo |
| Usługa systemd użytkownika (API w tle) | prawdziwe ceny na żywo, mało pracy | nie działa przy uśpieniu i wyłączeniu |
| Własny serwer / VPS | działa 24/7 | koszt, utrzymanie, potrzebne logowanie (dziś jest jeden lokalny użytkownik) |
| Paper trading u brokera (np. Alpaca) | dopasowanie po stronie serwera | konto zewnętrzne; portfele PLN, własne prowizje i wiele portfeli trzeba by budować obok (dostępności dla Ciebie nie sprawdzałem) |

Rekomendacja: **odtwarzanie + opcjonalnie systemd**. Serwer dopiero, gdy pojawią się konta lub telefon.

## Plan wdrożenia

**Etap 1 — reguły (czysta logika, bez sieci)**
- `packages/shared/src/market-hours/replay.ts`: reguła ceny dla świecy, czas sesji w przedziale, wybór interwału.
- Testy: każdy wiersz tabeli dla BUY i SELL, luka na otwarciu, STOP_LIMIT w jednej świecy, skrócona sesja, święto, zmiana czasu.

**Etap 2 — dane i schemat**
- `yahoo.provider.ts`, `composite-market-data.service.ts`, `market-data.interface.ts`: `getBars(symbol, interval, fromMs, toMs)` → świece + splity, błąd jako wyjątek; okna 1m po ≤ 8 dni; filtr zakresu i `null`; `BRK.B` → `BRK-B`.
- `db/schema.ts`: `orders.checked_until` (integer, ms), `orders.replay_issue` (text). Potem `pnpm --filter @invest/api db:generate` (migracje już są w `apps/api/drizzle`; `addColumnIfMissing` w `db/client.ts:50` zostaje tylko dla starych baz).
- `types/market.ts`: `QuoteSource` + `yahoo_replay`; `types/trading.ts`, `types/errors.ts`: pole `replay`, `ERR_ORDER_CATCHING_UP`.
- Testy na zapisanych odpowiedziach: dodatkowa świeca spoza zakresu, `null`, split, 422, pusty wynik.

**Etap 3 — silnik i API**
- `order-matcher.ts`: wydzielić zapis wykonania (dziś w `executeOrder`, linie 382–582) do funkcji przyjmującej cenę, kurs i czas; wykrywanie luki; `checked_until`.
- Nowy `engine/replay.ts`: pobieranie, oś czasu, ponowienia, stany.
- `app.ts`: start w tle, blokady 409, pole `replay`, endpointy „ponów” i „od teraz”.
- Testy (z `nowProvider` i fałszywymi świecami):
  - MARKET z nocy wykonuje się po otwarciu, choć aplikacja startuje 3 h później; `DAY` nie wygasa przed odtworzeniem;
  - dwa BUY przy gotówce na jeden: wygrywa wcześniejsze w czasie; SELL, potem BUY z uzyskanej gotówki;
  - kurs FX i prowizja z chwili wykonania;
  - ponowne uruchomienie i awaria w połowie nie dublują transakcji;
  - błąd sieci → `needs_review`; anulowanie podczas `catching_up` → 409;
  - uśpienie (skok zegara) nie daje wykonania po cenie bieżącej.

**Etap 4 — interfejs i historia**
- `apps/desktop/src/api/client.ts`, `hooks/useAppData.ts`, `components/tables.tsx`, formularze w `guide/` i `pro/`, `i18n/locales/{pl,en}`.
- Dzienne snapshoty z luki; plik usługi systemd i opis w README.

## Twoje decyzje

1. Czy blokować składanie nowych zleceń w portfelu podczas sprawdzania? (rekomenduję: tak)
2. STOP wewnątrz świecy: po `S` (rekomenduję) czy z narzuconym poślizgiem, np. 0,05%?
3. Niepewny STOP_LIMIT: tylko uzbroić (rekomenduję) czy zakładać wykonanie?
4. Gdy danych nie da się pobrać: czekać na Twoją decyzję (rekomenduję) czy po prostu działać od teraz?
5. Czy chcesz usługę systemd i dzienną historię z luki, czy na razie samo odtwarzanie?
