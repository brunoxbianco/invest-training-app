# Wstępny plan dalszych prac

Stan na 2026-12-23. Priorytet: aplikacja działająca w przeglądarce. Okno natywne (Tauri) jest opcjonalne i odłożone.

## Co już działa

- Konto wirtualne, wiele portfeli w USD / PLN / EUR / GBP, P&L z podziałem na akcje i walutę.
- Zlecenia MARKET / LIMIT / STOP / STOP_LIMIT, prowizje, spread walutowy, ułamki akcji.
- Kalendarz sesji USA i blokada wykonania po nieaktualnej cenie.
- Porównanie portfela z S&P 500 (SPY).
- Wykres świecowy / liniowy (w obu widokach), wyszukiwarka, obserwowane, katalog spółek, PL / EN.
- Zlecenia z czasu przerwy odtwarzane na danych historycznych.
- Testy: 73. ESLint, Prettier, CI, migracje bazy.

## Etap 1: poprawność silnika (zrobione)

Naprawione i pokryte testami: podwójne wykonanie zlecenia, rezerwacja gotówki pod otwarte zlecenia kupna, wygasanie `DAY`, pamiętanie stopu w `STOP_LIMIT`, Nowy Rok w kalendarzu, CORS (w tym zablokowane w przeglądarce `PATCH` i `DELETE`), zmiana dnia z WebSocketu Finnhub.

## Etap 2: porządki techniczne (zrobione)

ESLint + Prettier (`pnpm lint`, `pnpm format`), CI w `.github/workflows/ci.yml` (ruszy po wypchnięciu na GitHub, przy pull requeście i pushu do `main`), migracje drizzle-kit (`apps/api/drizzle`), README.

Drobne: paczka JS ma ok. 630 kB i Vite o tym ostrzega; można ją podzielić, gdy zacznie przeszkadzać.

## Etap 3: przebudowa GUI (pierwsza wersja gotowa, gałąź `gui-redesign`)

Dwa wyglądy przełączane w nagłówku (ustawienie „wygląd interfejsu”): **Przewodnik** (`apps/desktop/src/guide`) i **Pro** (`apps/desktop/src/pro`). Makiety: `docs/mockups/index.html`.

Do zrobienia:

- Poprawki po Twoim przeglądzie obu widoków.
- Więcej testów komponentów (są dla panelu zakupu i wykresu historii).

## Zlecenia z czasu, gdy aplikacja nie działała (zrobione, gałąź `offline-orders`)

Opis: [OFFLINE-ORDERS.md](OFFLINE-ORDERS.md). Do rozważenia później:

- Usługa systemd z API w tle (rzadsze przerwy).
- Dzienne punkty historii portfela z czasu przerwy.

## Etap 4: nowe funkcje (do wyboru)

| Funkcja | Po co | Nakład |
|---|---|---|
| Dziennik transakcji: uzasadnienie zakupu (pole `notes` już jest) | nauka na decyzjach | mały |
| Wskaźniki na wykresie (SMA, EMA, RSI) | analiza | średni |
| Alerty cenowe | wygoda | średni |
| Lekcje i słowniczek w aplikacji, tryb początkujący / pro (ustawienie już jest, nie zmienia interfejsu) | cel edukacyjny | średni |
| Dywidendy i splity | realizm, poprawne P&L | średni/duży |
| Symulacja na danych historycznych | nauka poza godzinami sesji | duży |
| Konta i synchronizacja, mobile | przyszłość | duży |

## Opcjonalnie później

- Okno natywne na Linuksie: `pnpm --filter @invest/desktop tauri:dev`. Biblioteki systemowe i Rust są zainstalowane, ale kompilacji nie sprawdzałem.

## Decyzje do podjęcia

- Które funkcje z etapu 4 są najważniejsze?
