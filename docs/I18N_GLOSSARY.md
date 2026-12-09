# Localization glossary (official Dark Souls names)

Companion of [I18N.md](I18N.md) and [I18N_STYLE_GUIDE.md](I18N_STYLE_GUIDE.md). Rule: a name that comes from Dark Souls Remastered is written the way **the game writes it in that language**, never translated literally and never invented.

## 1. Where the names come from

The names below are the names used by the game's own text in the languages the game ships (`msg/<LANGUAGE>/item.msgbnd.dcx` and `menu.msgbnd.dcx` of a Dark Souls Remastered install), read once by a local developer tool and reduced to the terms that our texts actually use. They are not copied wholesale: this table is only the vocabulary of the application's help texts.

| App language | Game text it follows | Note |
|---|---|---|
| en | English | |
| es | Latin American Spanish (`NSPANISH`) | The Spain text (`SPANISH`) abbreviates many names for space ("Alma Señor"); the Latin American text writes them out ("Alma de Señor"), which reads as neutral Spanish and fits our longer sentences. 133 of 725 menu strings differ between the two; neither text uses *vosotros* or *ordenador* in the checked menus. |
| fr, de, it, pl, ja, ko | the language of the same name | |
| pt-BR | Portuguese (`PORTUGUESE`) | The game's only Portuguese text is Brazilian ("Demônio", "Asilo"). |
| pt-PT | the same game text as pt-BR | There is no European Portuguese text in the game, and a player in Portugal sees these Brazilian names in the game, so the *names* match what they see. Everything around the names (the interface text) is European Portuguese and is **not** copied from pt-BR. |
| zh-CN | Simplified Chinese (`SCHINESE`) | |
| zh-TW | Traditional Chinese (`TCHINESE`) | Different terminology from zh-CN in many names ("渾沌" / "混沌"): use this column, do not convert characters. |
| tr, uk, cs, th, sv, fi, hu, no, nl, vi, ro, da | **none** | The game has no text in these languages (it has Russian, which is not part of this product). Proper names stay **English**, exactly as in the English column; only the sentence around them is translated. |

## 2. Official names

Columns: the English name as our texts write it, then the official name per language. `—` means the game text has no entry; use the English name. Where the English name in our text is shorter or longer than the official one (marked in the Note), use the official form that fits the sentence (for example the full official name once, the common short form afterwards).

### Places

| English (as our UI writes it) | es | fr | de | it | pt-BR | pl | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|---|---|---|---|---|---|
| Asylum (the start area) — *official: "Northern Undead Asylum"; the UI says "Asylum" for short* | Refugio de los no muertos norte | Refuge Nord des Mort-vivants | Nördliches Asyl der Untoten | Rifugio dei Non Morti | Asilo dos Mortos-vivos do Norte | Północny Azyl Nieumarłych | 北の不死院 | 북방의 불사자 수용소 | 北方不死院 | 北方不死院 |
| Firelink Shrine | Santuario del Enlace del Fuego | Sanctuaire de Lige-feu | Feuerband-Schrein | Santuario del Legame del Fuoco | Santuário do Elo de Fogo | Kaplica Firelink | 火継ぎの祭祀場 | 불 계승의 제사장 | 传火祭祀场 | 傳火祭祀場 |
| Firelink Altar | Altar del Enlace del Fuego | Autel de Lige-feu | Feuerband-Altar | Altare del Legame del Fuoco | Altar do Elo de Fogo | Ołtarz Firelink | 火継ぎの祭壇 | 불 계승의 제단 | 传火祭坛 | 傳火祭壇 |
| Undead Burg | Burgo de los no muertos | Village des Mort-vivants | Stadt der Untoten | Borgo dei Non Morti | Burgo dos Mortos-vivos | Miasto Nieumarłych | 城下不死街 | 불사의 도시 | 城外不死镇 | 城外不死鎮 |
| Undead Parish | Parroquia de los no muertos | Paroisse des Mort-vivants | Bezirk der Untoten | Chiesa dei Non Morti | Paróquia dos Mortos-vivos | Parafia Nieumarłych | 城下不死教区 | 불사의 교구 | 城外不死教区 | 城外不死教區 |
| Depths | Profundidades | Profondeurs | Untiefen | Profondità | Profundezas | Głębiny | 最下層 | 최하층 | 底层 | 底層 |
| Darkroot Garden | Jardín Tenebroso | Jardin de Noiresouche | Finsterwurz-Garten | Giardino Radiceoscura | Jardim da Raiz Negra | Ogród Darkroot | 黒い森の庭 | 검은 숲의 정원 | 黑森林庭院 | 黑森林庭院 |
| Blighttown | Ciudad Infestada | Hameau du crépuscule | Schandstadt | Città Infame | Cidade das Moléstias | Blighttown | 病み村 | 병자의 마을 | 病村 | 病村 |
| Tomb of the Giants | Tumba de los gigantes | Tombeau des Géants | Grabmal der Riesen | Tomba dei Giganti | Tumba dos Gigantes | Grobowiec Olbrzymów | 巨人墓場 | 거인의 묘지 | 巨人墓地 | 巨人墓地 |
| Demon Ruins | Ruinas de los demonios | Ruines démoniaques | Dämonenruinen | Rovine del Demone | Ruínas do Demônio | Demoniczne ruiny | デーモン遺跡 | 데몬 유적 | 恶魔遗迹 | 惡魔遺跡 |
| Anor Londo | Anor Londo | Anor Londo | Anor Londo | Anor Londo | Anor Londo | Anor Londo | アノール・ロンド | 아노르 론도 | 亚诺尔隆德 | 亞諾爾隆德 |
| Catacombs | Catacumbas | Catacombes | Katakomben | Catacombe | Catacumbas | Katakumby | 地下墓地 | 지하묘지 | 地下墓地 | 地下墓地 |
| Painted World (of Ariamis) | Mundo pintado de Ariamis | Monde d'Ariamis | Gemalte Welt von Ariamis | Mondo Dipinto di Ariamis | Mundo da Pintura de Ariamis | Malowany Świat Ariamis | エレーミアス絵画世界 | 에레미어스 회화세계 | 艾雷米雅斯的绘画世界 | 艾雷米雅斯的繪畫世界 |
| Duke's Archives | Los Archivos del Duque | Les Archives du Duc | Archiv des Herzogs | Archivi del Duca | A Biblioteca do Duque | Archiwa książęce | 公爵の書庫 | 공작의 서고 | 公爵书库 | 公爵書庫 |
| Kiln of the First Flame | Horno de la Llama original | Kiln de la Première Flamme | Ofen der Ersten Flamme | Fornace della Prima Fiamma | Fornalha da Primeira Chama | Piec Pierwszego Płomienia | 最初の火の炉 | 최초의 화로 | 初始之火的火炉 | 初始之火的火爐 |

### Bosses and characters

| English (as our UI writes it) | es | fr | de | it | pt-BR | pl | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|---|---|---|---|---|---|
| Asylum Demon | Demonio del Refugio | Démon du Refuge | Asyl-Dämon | Demone del Rifugio | Demônio do Asilo | Demon z Azylu | 不死院のデーモン | 수용소의 데몬 | 不死院恶魔 | 不死院惡魔 |
| Taurus Demon | Demonio de Tauro | Démon taureau | Taurus-Dämon | Demone del Toro | Demônio-touro | Demon taurus | 牛頭のデーモン | 소머리 데몬 | 牛头恶魔 | 牛頭惡魔 |
| Capra Demon | Demonio de Aries | Démon Capra | Ziegendämon | Demone Capra | Demônio-cabra | Demon Capra | 山羊頭のデーモン | 산양머리 데몬 | 山羊头恶魔 | 山羊頭惡魔 |
| Bell Gargoyle | Gárgola del campanario | Gargouille de la Cloche | Glocken-Gargoyle | Gargoyle della campana | Gárgula do Sino | Gargulec dzwonu | 鐘のガーゴイル | 종의 가고일 | 守钟的石像鬼 | 守鐘的石像鬼 |
| Centipede Demon | Demonio ciempiés | Démon mille-pattes | Tausendfußdämon | Demone centipede | Demônio-centopéia | Demon stonoga | 百足のデーモン | 지네 데몬 | 百足恶魔 | 百足惡魔 |
| Bed of Chaos | Lecho del caos | Foyer du Chaos | Chaoswesen von Izalith | Culla del Caos | Berço do Caos | Łoże Chaosu | 混沌の苗床 | 혼돈의 못자리 | 混沌的温床 | 渾沌的溫床 |
| Ceaseless Discharge | Descarga incesante | Décharge incessante | Lavastrom-Dämon | Scarica infinita | Alastramento Incessante | Nieustanne Wyładowanie | 爛れ続けるもの | 짓무른 자 | 持续溃烂的生物 | 持續潰爛的生物 |
| Four Kings | Cuatro Reyes | Quatre Rois | Vier Könige | Quattro Re | Quatro Reis | Czterej Królowie | 四人の公王 | 4인의 공왕 | 小隆德四王 | 小隆德四王 |
| Dark Sun Gwyndolin | Gwyndolin, el Sol Oscuro | Gwendolin le Soleil noir | Finstersonne Wendelin | Gwendolin il Sole Oscuro | Gwyndolin Sol Negro | Gwyndolin Mroczne Słońce | 陰の太陽グウィンドリン | 검은 태양 그윈돌린 | 黯影太阳葛温德林 | 黯影太陽葛溫德林 |
| Sanctuary Guardian | Guardián del Santuario | Gardien du sanctuaire | Mausoleumswächter | Guardiano del Santuario | Guardião do Santuário | Strażnik sanktuarium | 霊廟の聖獣 | 영묘의 성수 | 灵庙圣兽 | 靈廟聖獸 |
| Pinwheel | Remolino | Virevent | Feuerrad | Girandola | Catavento | Pinwheel | 三人羽織 | 삼인귀 | 三人尸术师 | 三人屍術師 |
| Gwyn, Lord of Cinder (the UI says "Lord Gwyn") | Gwyn, Señor de la Ceniza | Gwen, Seigneur des Cendres | Aschefürst Gwyn | Gwyn, Lord dei Tizzoni | Gwyn, Lorde das Cinzas | Gwyn, władca popiołów | 薪の王グウィン | 장작의 왕 그윈 | 乌薪王葛温 | 烏薪王葛溫 |
| Gravelord Nito | Nito, Rey del Cementerio | Seigneur des tombes Nito | Grabesfürst Nito | Nito il Re Tombale | Nito Lorde das Tumbas | Gravelord Nito | 墓王ニト | 묘왕 니토 | 墓王尼特 | 墓王尼特 |
| Seath the Scaleless | Seath el Descamado | Seath l'écorché | Seath der Schuppenlose | Seath il Senzascaglie | Seath, o Descamado | Seath Scaleless | 白竜シース | 백룡 시스 | 白龙希斯 | 白龍希斯 |

### Items

| English (as our UI writes it) | es | fr | de | it | pt-BR | pl | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|---|---|---|---|---|---|
| Lordvessel | Vasija del Señor | Calice royal | Herrschergefäß | Ricettacolo dei Lord | Urna do Lorde | Naczynie Władcy | 王の器 | 왕의 그릇 | 王器 | 王器 |
| Lord Soul | Alma de Señor | Âme du Seigneur | Fürstenseele | Anima di lord | Alma de Lorde | Dusza władcy | 王のソウル | 왕의 소울 | 王的灵魂 | 王的靈魂 |
| Key to the Seal | Llave del sello | Clé du sceau | Siegelschlüssel | Chiave del sigillo | Chave do selo | Klucz do pieczęci | 封印の鍵 | 봉인의 열쇠 | 封印钥匙 | 封印鑰匙 |
| Basement Key | Llave del sótano | Clé de la cave | Kellerschlüssel | Chiave dei sotterranei | Chave da seção inferior | Klucz do piwnicy | 下層の鍵 | 하층 열쇠 | 下层钥匙 | 下層鑰匙 |
| Master Key | Llave maestra | Passe partout | Generalschlüssel | Chiave universale | Chave-mestra | Główny klucz | 万能鍵 | 만능 열쇠 | 万能钥匙 | 萬能鑰匙 |
| Crest of Artorias | Emblema de Artorias | Emblème d'Artorias | Artorias-Wappen | Cimiero di Artorias | Brasão de Artorias | Klejnot rodowy Artoriasa | アルトリウスの紋章 | 아르토리우스의 문장 | 亚尔特留斯的徽章 | 亞爾特留斯的徽章 |
| Soul of a Lost Undead | Alma de no muerto perdido | Âme d'un Mort-vivant perdu | Seele (Verlorener Untoter) | Anima di non morto perduto | Alma de Morto-Vivo perdido | Dusza zaginionego nieumarłego | 故も知らぬ不死のソウル | 신원미상의 소울 | 来历不明不死人的灵魂 | 來歷不明不死人的靈魂 |
| Soul of a Great Hero | Alma de gran héroe | Grande Âme (Héros) | Seele (Bedeutender Held) | Anima di un grande eroe | Alma de grande herói | Dusza wielkiego bohatera | 偉大な英雄のソウル | 위대한 영웅의 소울 | 伟大英雄的灵魂 | 偉大英雄的靈魂 |
| Humanity | Humanidad | Humanité | Menschlichkeit | Umanità | Humanidade | Człowieczeństwo | 人間性 | 인간성 | 人性 | 人性 |
| Alluring Skull | Calavera seductora | Crâne élégant | Köderschädel | Teschio esca | Caveira de fascínio | Ponętna czaszka | 誘い頭蓋 | 매혹적인 해골 | 诱敌头盖骨 | 誘敵頭蓋骨 |
| Sunlight Maggot | Gusano de luz solar | Ver solaire | Sonnenlicht-Made | Larva del sole | Verme da luz solar | Słoneczny Robak | 太陽虫 | 태양충 | 太阳虫 | 太陽蟲 |
| Skull Lantern | Calavera farol | Lanterne crâne | Schädellaterne | Lanterna del teschio | Candeeiro de caveira | Latarnia czaszki | 頭蓋ランタン | 해골 랜턴 | 头盖骨提灯 | 頭蓋骨提燈 |
| Antiquated Dress | Vestido anticuado | Tunique surannée | Altertümliches Gewand | Abito antiquato | Vestido antiquado | Staroświecka Suknia | 古めかしいドレス | 고풍스러운 드레스 | 古典礼服 | 古典禮服 |
| Antiquated Gloves | Guantes anticuados | Gants surannés | Altertümliche Handschuhe | Guanti antiquati | Manguitos antiquados | Staroświeckie Rękawice | 古めかしいロンググローブ | 고풍스러운 롱 글러브 | 古典长手套 | 古典長手套 |
| Antiquated Skirt | Falda anticuada | Jupe surannée | Altertümlicher Rock | Gonna antiquata | Saia antiquada | Staroświecka Spódnica | 古めかしいスカート | 고풍스러운 스커트 | 古典裙子 | 古典裙子 |
| Large Ember — *the UI says "ember(s)" for this kind of item: use the word the game uses for "ember" (the last word of the name)* | Brasa grande | Grande braise | Große Glut | Tizzone grande | Grande braseiro | Duży żar | 大きな種火 | 큰 불씨 | 大块余烬 | 大塊餘燼 |
| Very Large Ember | Brasa muy grande | Très gr. braise | Riesen-Glut | Tizz. gigante | Enorme braseiro | Bardzo duży żar | とても大きな種火 | 매우 큰 불씨 | 特大块余烬 | 特大塊餘燼 |

### Starting classes

| English (as our UI writes it) | es | fr | de | it | pt-BR | pl | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|---|---|---|---|---|---|
| Warrior | Guerrero | Guerrier | Krieger | Guerriero | Guerreiro | Wojownik | 戦士 | 전사 | 战士 | 戰士 |
| Knight | Caballero | Chevalier | Ritter | Cavaliere | Cavaleiro | Rycerz | 騎士 | 기사 | 骑士 | 騎士 |
| Wanderer | Viajante | Aventurier | Vagabund | Viandante | Andarilho | Wędrowiec | 放浪者 | 방랑자 | 流浪者 | 流浪者 |
| Thief | Ladrón | Voleur | Dieb | Ladro | Ladrão | Złodziej | 盗人 | 도적 | 小偷 | 小偷 |
| Bandit | Bandido | Bandit | Bandit | Bandito | Bandido | Bandyta | 山賊 | 산적 | 山贼 | 山賊 |
| Hunter | Cazador | Chasseur | Jäger | Cacciatore | Caçador | Łowca | 狩人 | 사냥꾼 | 猎人 | 獵人 |
| Sorcerer | Hechicero | Sorcier | Zauberer | Stregone | Feiticeiro | Czarodziej | 魔術師 | 마술사 | 魔法师 | 魔法師 |
| Pyromancer | Piromántico | Pyromancien | Pyromant | Piromante | Piromante | Piromanta | 呪術師 | 주술사 | 咒术师 | 咒術師 |
| Cleric | Clérigo | Clerc | Kleriker | Chierico | Clérigo | Kapłan | 聖職者 | 성직자 | 圣职 | 聖職 |
| Deprived | Marginado | Mendiant | Bettler | Discriminato | Despojado | Człowiek znikąd | 持たざるもの | 거지 | 一无所有 | 一無所有 |

### General vocabulary

| English (as our UI writes it) | es | fr | de | it | pt-BR | pl | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|---|---|---|---|---|---|
| Undead — *the people and the enemies; also inside "Undead Burg", "Undead Parish"* | No muertos | Mort-vivant | Untote | Non morto | Morto-vivo | Nieumarły | 不死 | 불사 | 不死人 | 不死人 |
| Hollow — *a hollowed Undead* | Hueco | Carcasse | Hülle | Essere vuoto | Vazio | Pusty | 亡者 | 망자 | 游魂 | 遊魂 |
| Bonfire | Hoguera | Feu | Leuchtfeuer | Falò | Fogueira | Ognisko | 篝火 | 화톳불 | 营火 | 營火 |

Currency "souls": es Almas, fr Âmes, de Seelen, it Anime, pt-BR Almas, pl Dusze, ja ソウル, ko 소울, zh-CN 灵魂, zh-TW 靈魂 (taken from the game's item names such as "Soul of a Lost Undead"). In English, Ctrl and the like are never part of this table.

## 3. Names with no official text anywhere in the game

Ordinary enemies are not named anywhere in the game's text, and neither are some places and characters. These names stay **in English in every language**, including the ones that have an official localization:

Titanite Demon(s), Drake(s), Bounding Demon(s), hydra(s), Mass of Souls, Mimic(s), the bridge Hellkite, Gargoyles (plural of Bell Gargoyle in running text: use the official "Bell Gargoyle" name's wording for your language), Gwynevere (the character: only her Talisman has an official localized spelling, so keep "Gwynevere" unless the sentence is about that item), Hellkite.

Do not invent "friendly" local names for them, and do not borrow fan translations.

Also with no entry of their own: **Undead Merchant**, **Andre of Astora**, **Embers** as a word of the UI (see Large Ember above), **Balder Knight(s)**, **mosquitoes**, the **Pinwheel masks**, and the **fog gate** itself (the fog randomizer's own term, not a game term: describe it plainly in your language, e.g. a gate of fog, and keep that one description everywhere).

Characters whose names the game spells in a non-Latin script (their Latin form is the same in every other language; the Polish game text only inflects them, "Priscilli", "Vamosa"). The names are in the game's item names ("Priscilla's Dagger", "Hammer of Vamos", "Balder Side Sword"):

| English | ja | ko | zh-CN | zh-TW |
|---|---|---|---|---|
| Priscilla | プリシラ | 프리실라 | 普利希拉 | 普利希拉 |
| Vamos | バモス | 바모스 | 巴摩斯 | 巴摩斯 |
| Balder (Knight) | バルデル | 발데르 | 巴勒德尔 | 巴勒德爾 |
| Gwynevere | keep Latin (the game's Talisman has no personal name in ja, ko, zh) | keep Latin | keep Latin | keep Latin |

## 4. Inflected languages and English names

Where a language declines nouns (pl, uk, cs, hu, fi, ro, tr, de) and the name stays English or is an official multi-word name, put the name in its dictionary form in a construction that does not need a case ending ("the boss Pinwheel", "the item called Lordvessel", a hyphen or apostrophe suffix where the language's own rules prescribe one for foreign names). Official localized names (Polish "Naczynie Władcy", German "Herrschergefäß") are ordinary words and are declined normally.
