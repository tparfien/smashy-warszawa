# Smashy Warszawa

Arcade'owa gra pościgowa 3D w stylu **Smashy Road: Wanted**, osadzona w rozpoznawalnym **Centrum Warszawy**!

## Co znajdziesz na mapie?
- **Pałac Kultury i Nauki (PKiN)** z podświetlanym zegarem na 4 strony świata, iglicą i szerokim **Placem Defilad** do driftu
- **Rondo Dmowskiego** z **Rotundą PKO** i **Patelnią** (Metro Centrum)
- **Dworzec Centralny** i falujący dach **Złotych Tarasów**
- **Novotel Warszawa Centrum**
- **Rondo de Gaulle'a** ze słynną **Palmą**
- **Park Świętokrzyski** z fontanną
- **Wieżowce Woli** (styl Varso Tower i InterContinental) oraz kamienice na **Nowym Świecie / Marszałkowskiej / MDM** z polskimi szyldami
- **Wisła** z **Bulwarami Wiślanymi** i **Mostem Poniatowskiego** (uważaj, żeby nie wpaść do wody!)
- Żółto-czerwone **warszawskie tramwaje** na Marszałkowskiej i Al. Jerozolimskich oraz **autobusy ZTM**
- **Zniszczalne budynki i gruzowiska** (Warszawa i Bydgoszcz): kolejne uderzenia i salwy stopniowo niszczą elewację (pęknięcia → przechył i dym → zawalenie i zasypanie części pobliskiej ulicy gruzem!):
  - lekki samochód (`Maluch`, `Polonez`, `Taxi`, `Syrena`, `GT`) — lekkie uszkodzenia
  - ciężki pojazd (`Dostawczak`, `Wóz AT / Dzik`, `SWAT`) — większe uszkodzenia
  - taranowanie **Czołgiem** — duże uszkodzenia
  - **salwa z działa czołgu** (`F` / `E` lub czołg wojskowy 5★) — największe zniszczenia

## Pojazdy i ulepszenia w garażu
Zbieraj **złotówki (`zł`)** na ulicach (plus bonus za wynik po każdej rundzie!), żeby:
- **Ulepszać wybrane auto** (poziomy `Lv.1–5`): **Silnik** (prędkość i przyspieszenie), **Pancerz** (HP i siła taranowania), **Turbo** (szybsze ładowanie i dłuższy dopalacz)
- **Odblokowywać coraz potężniejsze maszyny**:
  - `Maluch 126p`, `Polonez Borewicz`, `Warszawskie Taxi`, `Dostawczak` (darmowe)
  - `Syrena Turbo` (`100 zł`)
  - `Warszawianka GT` (`250 zł`)
  - `Wóz AT / Dzik` (`450 zł`)
  - `Czołg Rudy 102` (`800 zł`) — miażdży blokady i **strzela z działa (`F` / `E`)**!
  - `Samolot Iskra` (`1400 zł`) — **lata nad budynkami, tramwajami i Wisłą!**

## Sterowanie
- **W / A / S / D** lub **strzałki** — jazda / lot
- **Spacja** — drift / hamulec ręczny
- **Shift** — Turbo
- **F / E** — wystrzał z działa (w **Czołgu Rudy 102**)
- **M** (lub kliknięcie minimapy) — powiększ mapę Centrum Warszawy i zapauzuj grę
- **AUTO-GAZ** — przełącznik w prawym górnym rogu (styl Smashy Road jedną ręką)
- **P / Esc** — pauza
- **N** — wycisz / włącz dźwięk
- **Enter / R** — szybki restart po zakończeniu rundy
- Na telefonie: duże przyciski dotykowe (`◀ ▶` z przesuwaniem kciuka, `GAZ`, `HAM`, `DRIFT`, `⚡ TURBO`)

## Stopniowe otwieranie ulic (5 etapów)
Wraz z czasem ucieczki (lub wynikiem) barierki **robót drogowych** opadają i otwierają kolejne części Warszawy:
1. **Start** — **Ścisłe Centrum** (Rondo Dmowskiego, PKiN, Rotunda, Novotel, Dworzec Centralny, Złote Tarasy, Park Świętokrzyski)
2. **20 s / 350 pkt** — **Nowy Świat, Palma i Biedronka**
3. **45 s / 950 pkt** — **Wola i wieżowce** (Al. Jana Pawła II, Towarowa)
4. **75 s / 1800 pkt** — **Bulwary Wiślane i Most Poniatowskiego**
5. **105 s / 3000 pkt** — **Grzybowska i Trasa Łazienkowska** (cała mapa!)

## Poziomy pościgu (1–5 ★)
1. ★ **Patrol** — radiowozy Policji na sygnale
2. ★★ **Pościg** — szybsze pościgi i blokady drogowe
3. ★★★ **Antyterroryści** — opancerzone wozy AT / Dzik
4. ★★★★ **Śmigłowiec** — policyjny helikopter z reflektorem
5. ★★★★★ **Wojsko!** — czołg ostrzeliwujący okolicę z widocznym strefowym ostrzeżeniem

## Jak uruchomić lokalnie
```bash
cd smashy_warszawa
python3 -m http.server 8090
```
Następnie otwórz w przeglądarce: `http://localhost:8090/`

## Natywna aplikacja na iPhone'a (Capacitor 9 / SPM)
Projekt jest spakowany w natywną aplikację iOS (`ios/App/App.xcodeproj`) z pluginami **Haptics** (`Taptic Engine`), **Preferences** (`UserDefaults`), **StatusBar** i **App** (auto-pauza przy wyjściu / połączeniu telefonicznym):
```bash
cd smashy_warszawa
npm run sync:ios   # kopiuje aktualny kod do www/ i synchronizuje Xcode
npm run open:ios   # otwiera projekt w Xcode
```
W Xcode wybierz swój **Team** w `App → Signing & Capabilities`:
- **Bezpośrednio na iPhone**: podłącz telefon kablem i kliknij **Run (▶)**
- **Dla syna zdalnie (TestFlight)**: `Product → Archive → Distribute App → TestFlight & App Store` (Bundle ID: `pl.tparfien.smashywarszawa`)
