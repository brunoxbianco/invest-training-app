# Wstępny plan dalszych prac

Stan na 2026-12-23. Priorytet: aplikacja działająca w przeglądarce. Okno natywne (Tauri) jest opcjonalne i odłożone.

## Co już działa

- Konto wirtualne, wiele portfeli w USD / PLN / EUR / GBP, P&L z podziałem na akcje i walutę.
- Zlecenia MARKET / LIMIT / STOP / STOP_LIMIT, prowizje, spread walutowy, ułamki akcji.
- Kalendarz sesji USA i blokada wykonania po nieaktualnej cenie.
- Wykres świecowy / liniowy, wyszukiwarka, obserwowane, katalog spółek, PL / EN.
- Testy: 40 (shared + api). Frontend nie ma testów.

## Etap 1: poprawność silnika (zrobione)

Naprawione i pokryte testami: podwójne wykonanie zlecenia, rezerwacja gotówki pod otwarte zlecenia kupna, wygasanie `DAY`, pamiętanie stopu w `STOP_LIMIT`, Nowy Rok w kalendarzu, CORS (w tym zablokowane w przeglądarce `PATCH` i `DELETE`), zmiana dnia z WebSocketu Finnhub.

## Etap 2: porządki techniczne

- ESLint + Prettier, CI na GitHubie (typecheck, test, build).
- Migracje bazy (drizzle-kit). Na razie jedną nową kolumnę dodaje `addColumnIfMissing` w `apps/api/src/db/client.ts`.
- README: opis mówi nadal o aplikacji desktopowej pod Windows.

## Etap 3: przebudowa GUI

1. Ustalić kierunek: makiety 2-3 wariantów do wyboru.
2. Fundamenty: tokeny kolorów i typografii, wspólne komponenty (przycisk, pole, tabela, modal).
3. Router (adresy URL dla widoków, działające "wstecz") i warstwa danych (np. TanStack Query) zamiast ręcznych `setInterval`.
4. Widoki po kolei: Rynek, Portfel, Zlecenia, Ustawienia.
5. Domyślna cena stop w formularzu (95% ceny) jest sensowna dla sprzedaży, ale przy kupnie aktywuje się od razu.
6. Układ responsywny, stany ładowania i błędów (dziś część błędów jest po cichu ignorowana).
7. Podział dużego `MarketPage.tsx`.

## Etap 4: nowe funkcje (do wyboru)

| Funkcja | Po co | Nakład |
|---|---|---|
| Historia wartości portfela + wykres (tabela `portfolio_snapshots` już jest) | postępy w czasie | mały/średni |
| Porównanie z benchmarkiem (SPY) | czy bijesz rynek | mały |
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

- Kierunek wyglądu: terminal w stylu TradingView (jak teraz) czy prostszy, edukacyjny?
- Czy interfejs ma działać na telefonie?
- Które funkcje z etapu 4 są najważniejsze?
