# VISUAL_SPEC.md — Полный визуальный редизайн «Лёд и Секунды» (`Speed Skating Pro`)

Этот документ — исчерпывающее техническое и визуальное задание для переноса **всех 8 утверждённых экранов** в `games/09-speed-skating-pro` **точь-в-точь** с использованием уже готового, очищенного и нарезанного мега-пакета из **121 WebP-ассета в `public/` (всего `6.66 МБ`!)**, включая **360 кадров анимации (9 персонажей × 40 кадров в 3 ракурсах!)**, **8 панорам стадионов**, **10 чистых фонов экранов**, **12 открыток российских катков** и **48 прозрачных 3D-иконок/щитов/пропсов**.

> **Главный принцип:** полностью убрать «веб-дашбордность» (верхнюю браузерную полосу с 9 текстовыми вкладками, стандартные HTML `<select>` на виду, плоские тёмные прямоугольники и скролл на главном экране). Вся игра должна выглядеть как цельная глянцевая AAA 2.5D-игра на весь экран (`100dvh`, без лишнего скролла), с чистым русским UI (и сохранением полной локализации `ru` / `en` / `tr`).

---

## 1. Утверждённые визуальные референсы (`docs/visual-spec/refs/`) и сторы (`docs/visual-spec/store/`)

Все 9 утверждённых картинок лежат рядом с этим файлом (вне `public/`, в билд они не попадают):

| Файл референса | Экран / Режим |
| :--- | :--- |
| `docs/visual-spec/refs/01_hub_campus.jpg` | Экран 1 — Главный экран: интерактивная 3D-спортбаза (Desktop 16:9) |
| `docs/visual-spec/refs/02_race_setup.jpg` | Экран 2 — Глянцевая модалка настройки забега (дистанции, овал 333–500м, дивизион, камера) |
| `docs/visual-spec/refs/03a_race_indoor.jpg` | Экран 3А — Забег 2.5D в крытом ледовом дворце (Коломна / Крылатское / Кемерово / мир) |
| `docs/visual-spec/refs/03b_race_outdoor.jpg` | Экран 3Б — Забег 2.5D на открытом зимнем стадионе РФ (Вологда / Оленегорск / Киров и др.) |
| `docs/visual-spec/refs/04_results_podium.jpg` | Экран 4 — Финиш, победная стойка, щит разряда ЕВСК, сплиты и награды |
| `docs/visual-spec/refs/05_russia_map.jpg` | Экран 5 — Интерактивная карта всех катков России (34 арены) и карточка стадиона справа |
| `docs/visual-spec/refs/06_workshop_gear.jpg` | Экран 6 — Мастерская: подиум выбранного снаряжения слева + 4 вкладки и сетка карточек справа |
| `docs/visual-spec/refs/07_coaches_camps.jpg` | Экран 7 — Тренерский штаб (4 портрета) + нижняя полоса тренировочных сборов (`ЛЁД`, `ВЕЛО`, `ЗАЛ`, `ШТАНГА`, `ОТДЫХ`) |
| `docs/visual-spec/refs/08_mobile_vk_portrait.jpg` | Экран 8 — Мобильная вертикальная версия VK Mini Apps (`390×844` / `9:16`) |
| `docs/visual-spec/store/cover_1280x720.png` | Готовая промо-обложка 16:9 «ЛЁД И СЕКУНДЫ» для каталогов VK / Яндекс Игр |
| `docs/visual-spec/store/icon_512x512.png` | Готовая квадратная иконка `512×512` для VK / Яндекс Игр |

---

## 2. Полный каталог готовых production-ассетов (`public/`, 121 файл, `6.66 МБ`)

Все файлы уже очищены от хромакея (без зелёного ореола и артефактов на стыках), сжаты в WebP и имеют строго ASCII-имена:

### 2.1. 10 чистых фонов экранов без UI (`public/ui/`)
- `/ui/hub_campus_clean.webp` (`1376×768`) — главный экран Спортбазы (Desktop 16:9).
- `/ui/mobile_hero_clean.webp` (`768×1376`) — главный экран Спортбазы (Mobile 9:16).
- `/ui/russia_map_clean.webp` (`1376×768`) — чистая зимняя карта всей РФ от Калининграда/Мурманска до Камчатки с северным сиянием.
- `/ui/workshop_clean.webp` (`1376×768`) — тёплая деревянная мастерская с искрами от точильного станка.
- `/ui/podium_hero_clean.webp` (`1376×768`) — празднующий конькобежец слева + тёмно-синее боке справа для победного финиша.
- `/ui/results_dq_clean.webp` (`1376×768`) — драматичный зимний фон спортсмена на льду слева + боке справа для 2-го места / DQ / реванша.
- `/ui/coaches_hq_clean.webp` (`1376×768`) — современный тренерский штаб с панорамными окнами на каток для `Coaches.tsx` и `Training.tsx`.
- `/ui/hall_of_fame_clean.webp` (`1376×768`) — величественный Зал славы для `EvskBook.tsx` и `Leaderboards.tsx`.
- `/ui/pro_shop_clean.webp` (`1376×768`) — зимний олимпийский про-бутик для `Shop.tsx`.
- `/ui/career_locker_clean.webp` (`1376×768`) — профиль спортсмена в раздевалке сборной РФ (спортсмен слева, тёмное поле под 6 статов справа) для `CareerHub.tsx`.

> После перехода всех экранов на `*_clean.webp` старые файлы `public/ui/{hub_base_iso,russia_map_bg,workshop_bg,mobile_hero}.webp` можно удалить (проверив отсутствие ссылок).

### 2.2. 360 кадров анимации конькобежцев — 9 персонажей × 40 кадров в 3 ракурсах (`public/race/`)

У **КАЖДОГО из 9 персонажей** готовы **3 согласованных прозрачных RGBA WebP спрайт-листа**:

| Персонаж / Скин | Когда использовать | 24 кадра (Трансляция `2048×768`, `8×3`) | 8 кадров (Со спины `1024×512`, `4×2`) | 8 кадров (В лоб `1024×512`, `4×2`) |
| :--- | :--- | :--- | :--- | :--- |
| **Игрок РФ (муж.)** | Базовый муж. дивизион | `/race/skater_player_sheet.webp` | `/race/skater_player_chase.webp` | `/race/skater_player_front.webp` |
| **Игрок РФ (жен.)** | `category === 'women'` | `/race/skater_female_sheet.webp` | `/race/skater_female_chase.webp` | `/race/skater_female_front.webp` |
| **Игрок Про-Золото** | Экипирован `suit_t4_aero_pro` | `/race/skater_gold_pro_sheet.webp` | `/race/skater_gold_pro_chase.webp` | `/race/skater_gold_pro_front.webp` |
| **Соперник Синий-Золото** | Базовый соперник (муж.) | `/race/skater_rival_sheet.webp` | `/race/skater_rival_chase.webp` | `/race/skater_rival_front.webp` |
| **Соперница Синий-Золото** | Базовая соперница (`women`) | `/race/skater_rival_female_sheet.webp` | `/race/skater_rival_female_chase.webp` | `/race/skater_rival_female_front.webp` |
| **Голландия (Оранжевый)** | Масс-старт / Херенвен / Кубок мира | `/race/skater_rival_orange_sheet.webp` | `/race/skater_rival_orange_chase.webp` | `/race/skater_rival_orange_front.webp` |
| **Сибирь (Бело-голубой)** | Масс-старт / Регионы РФ | `/race/skater_rival_iceblue_sheet.webp` | `/race/skater_rival_iceblue_chase.webp` | `/race/skater_rival_iceblue_front.webp` |
| **Канада (Чёрно-алый)** | Масс-старт / Калгари / Кубок мира | `/race/skater_rival_canada_sheet.webp` | `/race/skater_rival_canada_chase.webp` | `/race/skater_rival_canada_front.webp` |
| **Япония (Бело-золотой)** | Масс-старт / Кубок мира | `/race/skater_rival_japan_sheet.webp` | `/race/skater_rival_japan_chase.webp` | `/race/skater_rival_japan_front.webp` |

**Точная сетка спрайт-листов (единая для всех 9 персонажей!):**
1. **`*_sheet.webp` (`2048 × 768`, 8 столбцов × 3 строки, кадр `256×256`, опора `anchorX = 0.5`, `anchorY = 0.96`):**
   - **Строка `0` (`y = 0`, кадры `0..7`):** Плавный 8-кадровый цикл шага на прямой (толчок -> полное разгибание -> подъём конька в воздухе -> низкая группировка).
   - **Строка `1` (`y = 256`, кадры `0..7`):** Плавный 8-кадровый цикл глубокого виража 40° и перекрёстного шага с рукой за спиной.
   - **Строка `2` (`y = 512`, кадры `0..7`):** Спецфазы забега:
     - `col 0`: Стартовая стойка (`ready` / обратный отсчёт, рука у льда)
     - `col 1..3`: 3 фазы взрывного стартового разгона (первые ~40м после старта)
     - `col 4`: Классическая аэро-группировка с руками за спиной (слипстрим / `eco` / прокат)
     - `col 5`: Максимальный спринт-рывок (`БУСТ` / `spurt`)
     - `col 6`: Выпад коньком вперёд на ленточку (`photofinish` / последние 15м!)
     - `col 7`: Победный прокат с двумя кулаками вверх (`finished` при победе!)
   - Кадры смотрят вправо-вперёд; при движении влево (`facing < 0`) отражать через `ctx.scale(-1, 1)` (это также проверяется тестом `uiSmoke.test.ts`!).
2. **`*_chase.webp` (`1024 × 512`, 4×2, `256×256`, опора `0.5, 0.96`) — для режима камеры `chase_cam` (вид со спины!):**
   - Кадры `0..2`: левый толчок -> разгибание -> подъём; кадр `3`: прокат с руками за спиной.
   - Кадры `4..6`: правый толчок -> разгибание -> подъём; кадр `7`: глубокий наклон влево в вираж с руками за спиной (уже отзеркален влево!).
3. **`*_front.webp` (`1024 × 512`, 4×2, `256×256`, опора `0.5, 0.96`) — ракурс «в лоб на камеру» (выход из виража / финишная ТВ-камера!):**
   - Кадры `0..2`: левый толчок в лоб; кадр `3`: аэро-пуля в лоб; кадры `4..6`: правый толчок в лоб; кадр `7`: финишный бросок грудью на камеру!

### 2.3. 8 бесшовных параллакс-панорам арен (`public/race/`)
Выбор панорамы по стадиону и погоде (все обрезаны ровно по нижнему краю бортиков!):
- `/race/pano_indoor.webp` (`1376×710`) — крытые российские дворцы (`kolomna_center`, `moscow_krylatskoye`, `chelyabinsk_molniya`, `irkutsk_baikal`, `kemerovo_kuzbass`).
- `/race/pano_world_cup.webp` (`1376×741`) — мировые олимпийские дворцы (`heerenveen_thialf`, `calgary_oval`, `salt_lake_utah`).
- `/race/pano_arctic_aurora.webp` (`1376×737`) — заполярные арены (`murmansk_stroitel`, `olenegorsk_gornyak`, `monchegorsk_sever`, `arkhangelsk_trud`, `syktyvkar_respublikansky`).
- `/race/pano_alpine_day.webp` (`1376×737`) — высокогорные солнечные овалы (`almaty_medeo`, `chita_vysokogorye`, `divnogorsk_sputnik`).
- `/race/pano_outdoor.webp` (`1376×648`) — вечерние открытые стадионы РФ (`vologda_lokomotiv`, `cherepovets_stroitel`, `kirov_dinamo`, `yard_sshor`, `petrovka_dinamo`, `chistye_prudy_500`, `spb_ingria`, `nizhny_novgorod_trud`).
- `/race/pano_winter_day.webp` (`1376×737`) — дневные зимние стадионы РФ (`kostroma_urozhay`, `yaroslavl_slavneft`, `ivanovo_tekstilshchik`, `saransk_start`, `perm_yunost`, `yekaterinburg_yunost`, `omsk_krasnaya_zvezda`, `tomsk_trud`, `barnaul_klevchenya`, `khabarovsk_yunost`).
- `/race/pano_snowstorm.webp` (`1376×737`) — автоматически при сильном ветре / метели на открытом стадионе (`windMps >= 5`).
- `/race/pano_sunset.webp` (`1376×737`) — альтернативный «золотой закат» для финальных / титульных открытых стартов.

### 2.4. 8 прозрачных пропсов трассы и арены (`public/race/props/`, `256×256` RGBA WebP)
- `prop_curve_block.webp` — оранжевая фишка-маркер виража ISU
- `prop_photocell_gate.webp` — стойка электронного фотоэлемента линии старта/финиша
- `prop_finish_arch.webp` — финишная арка с шашечками
- `prop_zamboni.webp` — ледозаливочная машина Замбони (в меню/подготовке льда)
- `prop_rinkside_coach.webp` — тренер у бортика с доской сплитов (появляется у линии круга!)
- `prop_podium.webp` — 3-ступенчатый пьедестал 1–2–3 (для экрана результатов/рекордов)
- `prop_winter_spruce.webp` — заснеженная ель (для параллакса переднего плана)
- `prop_crossover_cone.webp` — жёлто-синий конус-указатель коридора перехода дорожек

### 2.5. Все 16 прозрачных 3D-иконок экипировки (`public/ui/gear/`, `256×256` RGBA WebP)
1-в-1 соответствие КАЖДОМУ из 14 предметов в `src/config/equipment.ts` + заточка + VIP:
- `blades_t1_steel` -> `/ui/gear/blades_steel.webp`
- `blades_t2_viking` -> `/ui/gear/blades_viking.webp`
- `blades_t3_carbon_clap` -> `/ui/gear/blades_clap_pro.webp`
- `blades_t4_gold_clap` -> `/ui/gear/blades_gold_clap.webp`
- `boots_t1_club` -> `/ui/gear/boots_club.webp`
- `boots_t2_thermo` -> `/ui/gear/boots_thermo.webp`
- `boots_t3_carbon_custom` -> `/ui/gear/boots_carbon.webp`
- `suit_t1_basic` -> `/ui/gear/suit_basic.webp`
- `suit_t2_windshell` -> `/ui/gear/suit_windshell.webp`
- `suit_t3_national_aero` -> `/ui/gear/suit_aero_ru.webp`
- `suit_t4_aero_pro` -> `/ui/gear/suit_gold_pro.webp`
- `visor_t1_clear` -> `/ui/gear/visor_clear.webp`
- `visor_t2_tinted_cutproof` -> `/ui/gear/visor_tinted_gloves.webp`
- `visor_t3_pro_shield` -> `/ui/gear/visor_helmet_aero.webp`
- Кнопка заточки -> `/ui/gear/sharpening_stone.webp`
- VIP / Без рекламы в Магазине -> `/ui/gear/shop_vip_pass.webp`

### 2.6. Щиты ЕВСК, 3D-иконки UI/медалей, портреты тренеров, сборы и аватары `VS`
- **8 глянцевых 3D-щитов ЕВСК (`public/ui/evsk/`, `256×256` RGBA):**
  `rank_3_jun.webp`, `rank_2_jun.webp`, `rank_1_jun.webp`, `rank_3_adult.webp`, `rank_2_adult.webp`, `rank_1_adult.webp`, `rank_kms.webp`, `rank_ms.webp` (для `ms` и `msmk`).
- **16 глянцевых 3D-иконок меню, HUD, медалей и погоды (`public/ui/icons/`, `256×256` RGBA):**
  `icon_coins.webp`, `icon_energy.webp`, `icon_workshop.webp`, `icon_coaches.webp`, `icon_map.webp`, `icon_trophy.webp`, `icon_stopwatch.webp`, `icon_shop.webp`, `medal_gold.webp`, `medal_silver.webp`, `medal_bronze.webp`, `icon_boost_flame.webp`, `icon_snowflake.webp`, `icon_wind.webp`, `icon_finish_flags.webp`, `icon_record_star.webp`.
- **8 портретов конькобежцев для табло `VS` и профиля (`public/ui/avatars/`, `256×256`):**
  `avatar_player_men.webp`, `avatar_player_women.webp`, `avatar_player_gold.webp`, `avatar_rival_navy.webp`, `avatar_rival_orange.webp`, `avatar_rival_iceblue.webp`, `avatar_rival_canada.webp`, `avatar_rival_japan.webp`.
- **4 портрета тренеров (`public/ui/coaches/`, `384×384`):**
  `veteran_mentor.webp`, `sprinter_tech.webp`, `stayer_strategist.webp`, `biomechanic.webp`.
- **4 иллюстрации сборов (`public/ui/camps/`, `384×384`):**
  `camp_ice.webp`, `camp_bike.webp`, `camp_gym.webp`, `camp_weights.webp`.
- **12 новых 3D-открыток российских стадионов (`public/arenas/`, `640×360` WebP):**
  Заменяют ВСЕ 11 бывших SVG-заглушек: `kirov_dinamo.webp`, `kostroma_urozhay.webp`, `monchegorsk_sever.webp`, `nizhny_novgorod_trud.webp`, `omsk_krasnaya_zvezda.webp`, `tomsk_trud.webp`, `barnaul_klevchenya.webp`, `divnogorsk_sputnik.webp`, `kemerovo_kuzbass.webp`, `chita_vysokogorye.webp`, `khabarovsk_yunost.webp` (+ бонус `vologda_lokomotiv_art.webp`). В `src/config/stadiums.ts` и `public/arenas/manifest.json` можно обновить их `localPath` на `./arenas/<id>.webp` (сохранив `.svg` как `fallbackSvgPath`), и тогда **34 из 34 арен** будут с полноценной графикой!

---

## 3. Дизайн-система (CSS-токены)

- **Шрифты:** `'Montserrat', 'Nunito', 'Segoe UI', system-ui, sans-serif` (без внешних блокирующих CDN; `font-variant-numeric: tabular-nums` для таймеров и валют).
- **Стекло HUD:** `rgba(11, 24, 48, 0.72)` + `backdrop-filter: blur(12px)` + `1px solid rgba(140, 215, 255, 0.35)`.
- **Глянцевые 3D-кнопки:**
  - Зелёный CTA (`СТАРТ`, `НА ЛЁД!`, `ВЫБРАТЬ`, `НАТОЧИТЬ`): `linear-gradient(180deg, #54e86c 0%, #22b83e 55%, #15872b 100%)` + `0 5px 0 #0d5c1d`.
  - Синий бейдж: `linear-gradient(180deg, #4ec4ff 0%, #1c7ed6 100%)` + `0 4px 0 #104b85`.
  - Золотой акцент: `linear-gradient(180deg, #ffd43b 0%, #f08c00 100%)` + `0 4px 0 #9c5200`.
  - Огненный `БУСТ`: радиальный градиент `#fff4b8 -> #ff922b -> #d9480f` + иконка `/ui/icons/icon_boost_flame.webp` + пульсирующее свечение.
- **Обязательно:** `100vw × 100dvh`, `overflow: hidden` на главном хабе и в забеге; `user-select: none`, запрет `contextmenu` и случайного скролла (`AGENTS.md`).

---

## 4. Детальная спецификация каждого из 8 экранов

### Экран 1 — Главный экран Спортбазы (`App.tsx` + `QuickStartHub.tsx`, реф `01_hub_campus.jpg`)
- **Убрать верхнюю браузерную панель с 9 вкладками (`TopBar`)!** Плавающий игровой HUD поверх `/ui/hub_campus_clean.webp` (`object-fit: cover`, `100dvh`):
  - **Верхний левый угол:** круглый аватар спортсмена (`/ui/avatars/avatar_player_men.webp` или `women` / `gold`) + капсулы с 3D-иконками: монеты (`/ui/icons/icon_coins.webp`), щит текущего разряда ЕВСК (`/ui/evsk/rank_*.webp`, клик открывает `evsk`) и энергия (`/ui/icons/icon_energy.webp`, `100 - fatigue`).
  - **Верхний правый угол:** стеклянные круглые кнопки `audio-mute-btn`, `lang-toggle-btn`, `nav-leaderboards`, `nav-shop` (`/ui/icons/icon_trophy.webp`, `/ui/icons/icon_shop.webp`).
  - **Интерактивные хотспоты на зданиях базы:** домик слева -> `nav-workshop`, спортзал справа сверху -> `nav-training`, судейская вышка/автобус -> `nav-stadiums`, центр льда -> модалка забега / старт.
  - **Нижний левый угол (док из 5 глянцевых кнопок с 3D-иконками из `/ui/icons/`):**
    1. `СНАРЯГА` (`nav-workshop` + `icon_workshop.webp`)
    2. `ТРЕНЕР` (`nav-coaches` + `icon_coaches.webp`)
    3. `КАРТА` (`nav-stadiums` + `icon_map.webp`)
    4. `НАГРАДЫ` (`nav-evsk` + `icon_trophy.webp`; рядом/в хедере `nav-career` «Карьера» с аватаром — сохранить все `nav-*` `data-testid` в DOM!)
    5. `СБОРЫ` (`nav-training` + `icon_energy.webp`)
  - **Нижний правый угол:** кликабельная плашка выбранного города/дистанции (`Вологда • 500м • 400м ⚙`, открывает Модалку Экрана 2) + огромная зелёная кнопка **`СТАРТ`** (`btn-start-race` + `btn-quick-race`).

### Экран 2 — Визуальная модалка настройки забега (реф `02_race_setup.jpg`)
- Глянцевое окно `НАСТРОЙКА ЗАБЕГА` поверх размытой базы:
  - Верхний баннер выбранного стадиона (`stadium.media.localPath`, `draggable="false"`, температура с `icon_snowflake.webp`, ветер с `icon_wind.webp`, кнопка `СМЕНИТЬ`).
  - Плитки дистанций (`distance-btn-{id}`), плитки овала (`track-preset-333/400/450/500/custom` + `input-custom-track-length` с валидацией `333..500` и `track-length-error`), тумблеры дивизиона (`category-btn-men/women`), камеры (`camera-btn-auto/tv_oval/chase_cam`), мини-портрет тренера (`/ui/coaches/{id}.webp`) и кнопка **`НА ЛЁД!`**.
  - Скрытые синхронизированные `<select className="sr-only">` (`select-stadium`, `select-distance`, `select-category`, `select-track-length`, `select-camera-mode`) рендерятся в DOM сразу на `QuickStartHub` для 100% совместимости с `uiSmoke.test.ts` и `e2e-tests`.

### Экран 3 — Забег 2.5D (`OvalRenderer.ts` + `SkaterPainter.ts` + `RaceHud.tsx`, рефы `03a_race_indoor.jpg` и `03b_race_outdoor.jpg`)
1. **Canvas 2.5D (`OvalRenderer.ts` + `SkaterPainter.ts`):**
   - **Верхние ~30%:** бесшовная параллакс-панорама из 8 файлов `/race/pano_*.webp` (тайлинг 2 копиями `drawImage` со сдвигом по углу на овале, бортики на `y = h * 0.30`).
   - **Нижние ~70%:** гладкий 2.5D-овал льда, красная разметка, объёмные пропсы из `/race/props/` (`prop_curve_block.webp`, `prop_photocell_gate.webp`, `prop_crossover_cone.webp`, `prop_rinkside_coach.webp` у отметки круга!), мягкие тени на льду и белые брызги крошки.
   - **9 персонажей × 40 кадров в 3 ракурсах:**
     - Выбор скина: игрок (`player` / `female` при `women` / `gold_pro` при `suit_t4_aero_pro`), соперники (`rival` / `rival_female` при `women`, а в Масс-старте и мировых стартах — уникальные скины `rival_orange`, `rival_iceblue`, `rival_canada`, `rival_japan`!).
     - Выбор листа по камере: в `chase_cam` рисуем `*_chase.webp` (вид со спины!), при выходе из виража/финишном ракурсе можно подключать `*_front.webp`, в `tv_oval` / `photofinish` рисуем 24-кадровый `*_sheet.webp` (строка 0 = прямая 8 кадров, строка 1 = вираж 8 кадров, строка 2 = старт/разгон/аэро-группировка/БУСТ/фотофиниш-выпад/победа!).
     - При движении влево (`facing < 0`) обязательно `ctx.scale(-1, 1)`. В Node/SSR (когда `typeof Image === 'undefined'`) работает процедурный fallback.
   - **Голографическое бирюзово-зелёное кольцо ритма** прямо на льду под коньками игрока (в перспективе `scale(1, 0.42)`, тики, шевроны, вспышка при `PERFECT`/`GOOD`).
2. **Ультра-чистый стеклянный HUD (`RaceHud.tsx`):**
   - **Нижний центр экрана на 100% свободен!**
   - Сверху слева: `КРУГ 1/2` (`race-lap-counter`).
   - Сверху центр: табло **`500м  |  0:34.82  |  -0.18с`** (`race-timer`, `coach-split-board`, `ghost-delta-badge`) + тонкая полоса дуэли `VS` с реальными мини-аватарами из `/ui/avatars/` (`skater-armband-player`, `skater-armband-opponent`, `lactate-gauge`, `heart-rate-value`).
   - Сверху справа: парящие белые иконки Пауза, Камера, Звук.
   - Снизу слева: крупный полупрозрачный стеклянный круг с белым коньком и **`Л`** (`btn-rhythm-push`).
   - Снизу справа: крупный стеклянный круг с коньком и **`П`** + над ним огненный круг **`БУСТ`** (`/ui/icons/icon_boost_flame.webp`, `pace-btn-spurt`).
   - Кнопка перехода `btn-lane-swap` плавно подсвечивается в зоне перехода; все требуемые `data-testid` (включая `pace-btn-eco`, `pace-btn-cruise`, `slipstream-indicator` с `data-oval-forward-gap`) аккуратно присутствуют в DOM без загромождения льда.

### Экран 4 — Финиш и ЕВСК (`ResultsScreen.tsx`, реф `04_results_podium.jpg`)
- Фон `/ui/podium_hero_clean.webp` (при победе) или `/ui/results_dq_clean.webp` (при DQ / проигрыше).
- Справа (x: 42–96%): золотая лента победы, крупное время (`finish-time-value`), сияющий 3D-щит достигнутого разряда ЕВСК (`/ui/evsk/rank_*.webp`, `evsk-result-badge`) + шкала до следующего разряда, медаль (`/ui/icons/medal_gold/silver/bronze.webp`), сплиты (`splits-table`) и 4 глянцевые кнопки (`btn-double-coins`/`btn-retry-rewarded`, `btn-share-rank-card`/`btn-share-ghost`, `ЕЩЁ ЗАБЕГ`, `БАЗА`).

### Экран 5 — Карта катков РФ (`StadiumsMap.tsx`, реф `05_russia_map.jpg`)
- Полноэкранный фон `/ui/russia_map_clean.webp`, фильтры регионов сверху, интерактивные пины всех 34 арен по реальным координатам РФ + плашка мировых арен.
- Справа: глянцевая карточка выбранной арены с её фото/открыткой (теперь 34/34 WebP!), иконками погоды (`icon_snowflake.webp`, `icon_wind.webp`), лицензией и кнопкой `ВЫБРАТЬ`.
- Внизу: компактная горизонтальная лента всех 34 мини-карточек (`stadium-card-{id}`, `draggable="false"`, `media.localPath`, `media.license`, `Ветер: ... м/с` / `Wind: ... m/s`) для быстрого выбора и 100% прохождения `uiSmoke.test.ts`.

### Экран 6 — Мастерская (`Workshop.tsx`, реф `06_workshop_gear.jpg`)
- Фон `/ui/workshop_clean.webp`.
- Слева: неоновый подиум с парящей 3D-иконкой выбранной вещи (`/ui/gear/*.webp`), 4 шкалы характеристик, `blade-sharpness-value`, зелёная кнопка `НАТОЧИТЬ` с `/ui/gear/sharpening_stone.webp` (`btn-sharpen-blades`), 3 кнопки загиба (`МЯГКИЙ`/`СРЕДНИЙ`/`ЖЁСТКИЙ` + скрытый `<select data-testid="select-blade-bend">`).
- Справа: 4 вкладки (`ЛЕЗВИЯ`, `БОТИНКИ`, `КОСТЮМ`, `ШЛЕМ`) и сетка карточек (`gear-item-{id}`) с 14 уникальными прозрачными 3D-иконками из `/ui/gear/`.

### Экран 7 — Тренеры и Сборы (`Coaches.tsx` + `Training.tsx`, реф `07_coaches_camps.jpg`)
- Фон `/ui/coaches_hq_clean.webp`.
- `Coaches.tsx`: 4 глянцевые карточки (`coach-card-{id}`) с чистыми портретами `/ui/coaches/{id}.webp`.
- `Training.tsx`: 4 иллюстрированные карточки сборов (`camp-btn-{id}`) с `/ui/camps/camp_{id}.webp`, шкала формы/усталости (`training-fatigue-warning` при >75%) и зелёная кнопка `ОТДЫХ` (`btn-rest-recovery`).
- `CareerHub.tsx`: фон `/ui/career_locker_clean.webp`, 6 полос прокачки `stat-row-*` справа.
- `EvskBook.tsx` & `Leaderboards.tsx`: фон `/ui/hall_of_fame_clean.webp`, 3D-щиты `/ui/evsk/rank_*.webp`, медали `/ui/icons/medal_*.webp`.
- `Shop.tsx`: фон `/ui/pro_shop_clean.webp`, иконки `/ui/gear/shop_vip_pass.webp`, `blades_gold_clap.webp`, `suit_gold_pro.webp`, `sharpening_stone.webp`.

### Экран 8 — Мобильный VK Mini Apps (`390×844`, реф `08_mobile_vk_portrait.jpg`)
- При `@media (max-width: 767px)`: фон `/ui/mobile_hero_clean.webp`, верхняя строка ресурсов, плашка события `ВОЛОГДА • 500м ⚙`, 3 полупрозрачных кольца статов, сетка `2×2` крупных цветных плиток (`СНАРЯГА`, `КАРТА РФ`, `ТРЕНЕРЫ`, `СБОРЫ`) с 3D-иконками и огромная зелёная кнопка `СТАРТ` (`60px`), без горизонтального скролла.

---

## 5. КРИТИЧЕСКИЕ ТЕХНИЧЕСКИЕ ОГРАНИЧЕНИЯ (НЕ ЛОМАТЬ ТЕСТЫ И МОДЕРАЦИЮ!)

1. **`tests/uiSmoke.test.ts` — точный счётчик `createLinearGradient` в `OvalRenderer`:**
   - Без драфта на той же дорожке: **ровно `3` вызова** (`expect(gradSpy).toHaveBeenCalledTimes(3)`).
   - С драфтом на той же дорожке: **ровно `6` вызовов** (`expect(gradSameSpy).toHaveBeenCalledTimes(6)`).
   - **НИКОГДА** не добавлять лишних вызовов `ctx.createLinearGradient(...)` в `OvalRenderer` / `SkaterPainter`! Используйте `createRadialGradient`, `drawImage`, `rgba(...)`.
2. **`tests/uiSmoke.test.ts` — отражение спрайта в `photofinish`:**
   - При `facing < 0` обязательно вызывать `ctx.scale(-1, 1)`.
3. **Обязательные `data-testid` в DOM:**
   - `App` + `QuickStartHub`: `app-root`, `btn-quick-race`, `nav-career`, `nav-stadiums`, `nav-training`, `nav-workshop`, `nav-coaches`, `nav-evsk`, `nav-leaderboards`, `nav-shop`, `audio-mute-btn`, `lang-toggle-btn`, `select-stadium`, `select-distance`, `select-category`, `select-track-length`, `input-custom-track-length`, `select-camera-mode`, `btn-start-race`, `quick-ghost-banner`, `track-length-error` (`role="alert"`, `aria-invalid="true"`).
   - `RaceHud`: `race-phase`, `race-timer`, `race-lap-counter`, `race-track-length`, `race-timescale`, `skater-armband-player`, `skater-armband-opponent`, `crossover-corridor`, `slipstream-indicator` (с `data-oval-forward-gap="X.XX"`), `rhythm-feedback`, `lactate-gauge`, `heart-rate-value`, `pace-btn-eco`, `pace-btn-cruise`, `pace-btn-spurt`, `btn-rhythm-push`, `btn-lane-swap`, `ghost-delta-badge`, `coach-split-board`, `race-pause-overlay`.
   - `ResultsScreen`: `results-screen`, `finish-time-value`, `splits-table`, `evsk-result-badge`, `evsk-timing-notice`, `obstruction-penalty-notice`, `btn-share-rank-card`, `btn-share-ghost`, `btn-double-coins`, `btn-retry-rewarded`.
   - Мета-экраны: `stat-row-*`, `stadium-card-*` (все 34), `camp-btn-*`, `btn-rest-recovery`, `training-fatigue-warning`, `blade-sharpness-value`, `btn-sharpen-blades`, `select-blade-bend`, `coach-card-*`, `evsk-tier-*`, `leaderboard-table`, `shop-rew-emergency_sharpen`, `shop-iap-no_ads`.
4. **Локализация (`ru` / `en` / `tr`) и `AGENTS.md`:**
   - Все тексты через `src/locales/{ru,en,tr}.json`, 0 сырых ключей (`RAW_KEY_RE`), только ASCII-имена в `public/`, пауза звука при `blur`/`visibilitychange`/рекламе, распакованный билд < 20 МБ (с полным мега-пакетом ~10.2 МБ!).

---

## 6. Чеклист обязательной проверки после завершения

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build:vk
npm.cmd run build:yandex
npx.cmd vitest run --config vitest.e2e.config.ts e2e-tests/tier1-build-and-boot.e2e.test.ts
```

Затем проверить `npx.cmd vite preview --port 4173 --outDir dist-vk` на **Desktop `1280×720`** и **Mobile `390×844`**: 0 ошибок в консоли, 0 битых картинок, 0 горизонтального скролла.
