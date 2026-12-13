using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using SoulsFormats;
using SoulsIds;
using static SoulsIds.GameSpec;

namespace FogHost
{
    /// <summary>
    /// FogMod writes its four own texts (<c>Event_text_</c> entries 15000280 to 15000283) into the menu file of one language folder only: the request's
    /// language. The game reads the folder of the language it runs in, so in every other language the entries did not exist and the game printed a
    /// placeholder (<c>?ActionEventInfo?</c>, for example as a bonfire menu line) in their place.
    /// This class adds the same four entries, worded in that language, to the menu file of every other game language that is present in staging.
    /// The file of the request's language is never touched here: it stays exactly what FogMod wrote, so every file an existing Seed Code produced keeps
    /// its bytes (docs/GENERATION_COMPATIBILITY.md). Nothing here reads a seed or changes the world.
    /// </summary>
    public static class FogLocalizedMessages
    {
        public const string EventTextFmg = "Event_text_";
        /// <summary>Bonfire menu line that warps back to the start of the run.</summary>
        public const int ReturnToStartId = 15000280;
        /// <summary>Shown at a gate whose other side is still sealed in New Londo Ruins.</summary>
        public const int SealedId = 15000281;
        /// <summary>Warning shown when the game is online.</summary>
        public const int OnlineWarningId = 15000282;
        /// <summary>Action prompt of the warp to the Archive prison.</summary>
        public const int JailId = 15000283;

        public const string English = "ENGLISH";

        /// <summary>The language folders of Dark Souls Remastered (<c>msg/&lt;LANGUAGE&gt;</c>), in ordinal order.</summary>
        public static readonly IReadOnlyList<string> GameLanguages = Array.AsReadOnly(new[]
        {
            "ENGLISH", "FRENCH", "GERMAN", "ITALIAN", "JAPANESE", "KOREAN", "NSPANISH", "POLISH", "PORTUGUESE", "RUSSIAN", "SCHINESE", "SPANISH", "TCHINESE",
        });

        /// <summary><c>ReturnPattern</c> takes the place name as <c>{0}</c>; it names the place in its dictionary form, so no language needs an inflected name.</summary>
        private sealed record Phrases(string ReturnPattern, string Sealed, string OnlineWarning, string Jail, string JailRandomized);

        // The wording follows the game's own text in each language: the menu names ("Launch setting", "Network settings"), the word for the bonfire warp,
        // the Archive prison and New Londo Ruins are the game's terms, and every character below occurs in that language's game text.
        private static readonly IReadOnlyDictionary<string, Phrases> PhrasesByLanguage = new Dictionary<string, Phrases>(StringComparer.Ordinal)
        {
            ["FRENCH"] = new Phrases("Retour : {0}", "Scellé dans les Ruines de la Nouvelle Londo",
                "Fog Gate Randomizer ne fonctionne pas en ligne.\nModifiez Paramètres de lancement dans Paramètres réseau,\npuis rechargez la partie.",
                "Aller en prison", "Aller en prison (téléportation aléatoire)"),
            ["GERMAN"] = new Phrases("Rückkehr: {0}", "In den Ruinen von Neu-Londo versiegelt",
                "Fog Gate Randomizer funktioniert online nicht.\nÄndere die Starteinstellung in den Netzwerkeinstellungen\nund lade das Spiel neu.",
                "Ins Gefängnis gehen", "Ins Gefängnis gehen (zufälliger Teleport)"),
            ["ITALIAN"] = new Phrases("Ritorno: {0}", "Sigillato nelle Rovine di Petite Londo",
                "Fog Gate Randomizer non funziona online.\nModifica Impostazioni avvio in Impostazioni di rete,\npoi ricarica la partita.",
                "Vai in prigione", "Vai in prigione (teletrasporto casuale)"),
            ["JAPANESE"] = new Phrases("{0}に戻る", "小ロンド遺跡で封印されています",
                "Fog Gate Randomizerはオンラインでは正常に動作しません\nネットワーク設定のタイトル起動設定を変更して\nロードし直してください",
                "牢屋へ行く", "牢屋へ行く（ランダム転送）"),
            ["KOREAN"] = new Phrases("돌아가기: {0}", "작은 론도 유적에서 봉인되어 있습니다",
                "Fog Gate Randomizer는 온라인에서 정상적으로 작동하지 않습니다\n네트워크 설정에서 타이틀 기동 설정을 변경한 후\n다시 불러오십시오",
                "감옥으로 가기", "감옥으로 가기 (무작위 전송)"),
            ["NSPANISH"] = new Phrases("Regreso: {0}", "Sellado en las Ruinas de Nuevo Londo",
                "Fog Gate Randomizer no funciona en línea.\nCambia Configuración de inicio en Ajustes de red\ny vuelve a cargar la partida.",
                "Ir a la prisión", "Ir a la prisión (teletransporte aleatorio)"),
            ["POLISH"] = new Phrases("Powrót: {0}", "Zapieczętowane w Ruinach Nowego Londo",
                "Fog Gate Randomizer nie działa w trybie online.\nZmień Ustawienia uruchamiania w Ustawieniach sieci,\na potem wczytaj grę ponownie.",
                "Idź do więzienia", "Idź do więzienia (losowa teleportacja)"),
            ["PORTUGUESE"] = new Phrases("Retorno: {0}", "Selado nas Ruínas de Nova Londo",
                "Fog Gate Randomizer não funciona online.\nAltere Definir configuração em Configurações de rede\ne recarregue o jogo.",
                "Ir para a prisão", "Ir para a prisão (transporte aleatório)"),
            ["RUSSIAN"] = new Phrases("Возвращение: {0}", "Запечатано в Руинах Нового Лондо",
                "Fog Gate Randomizer не работает в сетевом режиме.\nИзмените пункт Настройка запуска в меню Параметры сети\nи загрузите игру заново.",
                "Отправиться в тюрьму", "Отправиться в тюрьму (случайный перенос)"),
            ["SCHINESE"] = new Phrases("返回{0}", "已在小隆德遗迹被封印",
                "Fog Gate Randomizer无法在联机状态下正常运作\n请在网络设定中变更启动设定\n然后重新读取游戏",
                "前往牢房", "前往牢房（随机传送）"),
            ["SPANISH"] = new Phrases("Regreso: {0}", "Sellado en las Ruinas de Nuevo Londo",
                "Fog Gate Randomizer no funciona en línea.\nCambia Configuración de inicio en Ajustes de red\ny vuelve a cargar la partida.",
                "Ir a la prisión", "Ir a la prisión (teletransporte aleatorio)"),
            ["TCHINESE"] = new Phrases("返回{0}", "已在小隆德遺跡被封印",
                "Fog Gate Randomizer無法在連線狀態下正常運作\n請在網路設定中變更啟動設定\n然後重新讀取遊戲",
                "前往牢房", "前往牢房（隨機傳送）"),
        };

        /// <summary>FogMod start name (both annotation sources and the default start) to the id of the game's own place name (<c>Place_name_</c> in <c>item.msgbnd</c>).</summary>
        public static readonly IReadOnlyDictionary<string, int> StartPlaceNameIds = new Dictionary<string, int>(StringComparer.Ordinal)
        {
            ["Asylum"] = 1810,
            ["Firelink Shrine"] = 1020,
            ["Undead Parish"] = 1011,
            ["Darkroot Garden"] = 1200,
            ["Blighttown"] = 1400,
            ["Depths"] = 1000,
            ["Demon Ruins"] = 1410,
            ["Sen's Fortress"] = 1500,
            ["Anor Londo"] = 1510,
            ["Anor Londo Cathedral"] = 1510,
            ["Painted World"] = 1100,
            ["Painted World of Ariamis"] = 1100,
            ["Tomb of the Giants"] = 1310,
            ["Catacombs"] = 1300,
            ["Duke's Archives"] = 1700,
            ["Lost Izalith"] = 1411,
            ["Oolacile Sanctuary"] = 1211,
            ["Oolacile Township"] = 1213,
        };

        /// <summary>The game's own place names per language, copied from the game text (place name id, then language). English is not listed: the English file keeps FogMod's wording.</summary>
        private static readonly IReadOnlyDictionary<int, IReadOnlyDictionary<string, string>> PlaceNames = new Dictionary<int, IReadOnlyDictionary<string, string>>
        {
            // Depths
            [1000] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Profondeurs",
                ["GERMAN"] = "Untiefen",
                ["ITALIAN"] = "Profondità",
                ["JAPANESE"] = "最下層",
                ["KOREAN"] = "최하층",
                ["NSPANISH"] = "Profundidades",
                ["POLISH"] = "Głębiny",
                ["PORTUGUESE"] = "Profundezas",
                ["RUSSIAN"] = "Глубины",
                ["SCHINESE"] = "底层",
                ["SPANISH"] = "Profundidades",
                ["TCHINESE"] = "底層",
            },
            // Undead Parish
            [1011] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Paroisse des Mort-vivants",
                ["GERMAN"] = "Bezirk der Untoten",
                ["ITALIAN"] = "Chiesa dei Non Morti",
                ["JAPANESE"] = "城下不死教区",
                ["KOREAN"] = "불사의 교구",
                ["NSPANISH"] = "Parroquia de los no muertos",
                ["POLISH"] = "Parafia Nieumarłych",
                ["PORTUGUESE"] = "Paróquia dos Mortos-vivos",
                ["RUSSIAN"] = "Уезд Нежити",
                ["SCHINESE"] = "城外不死教区",
                ["SPANISH"] = "Parroquia de los no muertos",
                ["TCHINESE"] = "城外不死教區",
            },
            // Firelink Shrine
            [1020] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Sanctuaire de Lige-feu",
                ["GERMAN"] = "Feuerband-Schrein",
                ["ITALIAN"] = "Santuario del Legame del Fuoco",
                ["JAPANESE"] = "火継ぎの祭祀場",
                ["KOREAN"] = "불 계승의 제사장",
                ["NSPANISH"] = "Santuario del Enlace del Fuego",
                ["POLISH"] = "Kaplica Firelink",
                ["PORTUGUESE"] = "Santuário do Elo de Fogo",
                ["RUSSIAN"] = "Храм Огня",
                ["SCHINESE"] = "传火祭祀场",
                ["SPANISH"] = "Santuario de Enlace de Fuego",
                ["TCHINESE"] = "傳火祭祀場",
            },
            // Painted World of Ariamis
            [1100] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Monde d'Ariamis",
                ["GERMAN"] = "Gemalte Welt von Ariamis",
                ["ITALIAN"] = "Mondo Dipinto di Ariamis",
                ["JAPANESE"] = "エレーミアス絵画世界",
                ["KOREAN"] = "에레미어스 회화세계",
                ["NSPANISH"] = "Mundo pintado de Ariamis",
                ["POLISH"] = "Malowany Świat Ariamis",
                ["PORTUGUESE"] = "Mundo da Pintura de Ariamis",
                ["RUSSIAN"] = "Нарисованный Мир Ариамис",
                ["SCHINESE"] = "艾雷米雅斯的绘画世界",
                ["SPANISH"] = "Mundo pintado de Ariamis",
                ["TCHINESE"] = "艾雷米雅斯的繪畫世界",
            },
            // Darkroot Garden
            [1200] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Jardin de Noiresouche",
                ["GERMAN"] = "Finsterwurz-Garten",
                ["ITALIAN"] = "Giardino Radiceoscura",
                ["JAPANESE"] = "黒い森の庭",
                ["KOREAN"] = "검은 숲의 정원",
                ["NSPANISH"] = "Jardín Tenebroso",
                ["POLISH"] = "Ogród Darkroot",
                ["PORTUGUESE"] = "Jardim da Raiz Negra",
                ["RUSSIAN"] = "Сад Темных Корней",
                ["SCHINESE"] = "黑森林庭院",
                ["SPANISH"] = "Jardín Tenebroso",
                ["TCHINESE"] = "黑森林庭院",
            },
            // Oolacile Sanctuary
            [1211] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Sanctuaire d'Oolacile",
                ["GERMAN"] = "Oolacile-Mausoleum",
                ["ITALIAN"] = "Santuario di Oolacile",
                ["JAPANESE"] = "ウーラシールの霊廟",
                ["KOREAN"] = "우라실의 영묘",
                ["NSPANISH"] = "Santuario de Oolacile",
                ["POLISH"] = "Sanktuarium Oolacile",
                ["PORTUGUESE"] = "Santuário de Oolacile",
                ["RUSSIAN"] = "Святилище Олачиля",
                ["SCHINESE"] = "乌拉席露灵庙",
                ["SPANISH"] = "Santuario de Oolacile",
                ["TCHINESE"] = "烏拉席露靈廟",
            },
            // Oolacile Township
            [1213] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Ville d'Oolacile",
                ["GERMAN"] = "Stadt Oolacile",
                ["ITALIAN"] = "Contea di Oolacile",
                ["JAPANESE"] = "ウーラシール市街",
                ["KOREAN"] = "우라실 시가지",
                ["NSPANISH"] = "Municipio de Oolacile",
                ["POLISH"] = "Parafia Oolacile",
                ["PORTUGUESE"] = "Município de Oolacile",
                ["RUSSIAN"] = "Поселок Олачиль",
                ["SCHINESE"] = "乌拉席露市镇",
                ["SPANISH"] = "Municipio de Oolacile",
                ["TCHINESE"] = "烏拉席露市鎮",
            },
            // The Catacombs
            [1300] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Les Catacombes",
                ["GERMAN"] = "Die Katakomben",
                ["ITALIAN"] = "Le Catacombe",
                ["JAPANESE"] = "地下墓地",
                ["KOREAN"] = "지하묘지",
                ["NSPANISH"] = "Las catacumbas",
                ["POLISH"] = "Katakumby",
                ["PORTUGUESE"] = "As Catacumbas",
                ["RUSSIAN"] = "Катакомбы",
                ["SCHINESE"] = "地下墓地",
                ["SPANISH"] = "Las catacumbas",
                ["TCHINESE"] = "地下墓地",
            },
            // Tomb of the Giants
            [1310] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Tombeau des Géants",
                ["GERMAN"] = "Grabmal der Riesen",
                ["ITALIAN"] = "Tomba dei Giganti",
                ["JAPANESE"] = "巨人墓場",
                ["KOREAN"] = "거인의 묘지",
                ["NSPANISH"] = "Tumba de los gigantes",
                ["POLISH"] = "Grobowiec Olbrzymów",
                ["PORTUGUESE"] = "Tumba dos Gigantes",
                ["RUSSIAN"] = "Склеп Великанов",
                ["SCHINESE"] = "巨人墓地",
                ["SPANISH"] = "Tumba de los gigantes",
                ["TCHINESE"] = "巨人墓地",
            },
            // Blighttown
            [1400] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Hameau du crépuscule",
                ["GERMAN"] = "Schandstadt",
                ["ITALIAN"] = "Città Infame",
                ["JAPANESE"] = "病み村",
                ["KOREAN"] = "병자의 마을",
                ["NSPANISH"] = "Ciudad Infestada",
                ["POLISH"] = "Blighttown",
                ["PORTUGUESE"] = "Cidade das Moléstias",
                ["RUSSIAN"] = "Чумной Город",
                ["SCHINESE"] = "病村",
                ["SPANISH"] = "Ciudad Infestada",
                ["TCHINESE"] = "病村",
            },
            // Demon Ruins
            [1410] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Ruines démoniaques",
                ["GERMAN"] = "Dämonenruinen",
                ["ITALIAN"] = "Rovine del Demone",
                ["JAPANESE"] = "デーモン遺跡",
                ["KOREAN"] = "데몬 유적",
                ["NSPANISH"] = "Ruinas de los demonios",
                ["POLISH"] = "Demoniczne ruiny",
                ["PORTUGUESE"] = "Ruínas do Demônio",
                ["RUSSIAN"] = "Руины Демонов",
                ["SCHINESE"] = "恶魔遗迹",
                ["SPANISH"] = "Ruinas de los demonios",
                ["TCHINESE"] = "惡魔遺跡",
            },
            // Lost Izalith
            [1411] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Izalith la perdue",
                ["GERMAN"] = "Verlorenes Izalith",
                ["ITALIAN"] = "Lost Izalith",
                ["JAPANESE"] = "混沌の廃都イザリス",
                ["KOREAN"] = "폐허 도시 이자리스",
                ["NSPANISH"] = "Izalith perdida",
                ["POLISH"] = "Zagubione Izalith",
                ["PORTUGUESE"] = "Izalith Perdida",
                ["RUSSIAN"] = "Забытый Изалит",
                ["SCHINESE"] = "混沌废都伊札里斯",
                ["SPANISH"] = "Izalith perdida",
                ["TCHINESE"] = "渾沌廢都伊札里斯",
            },
            // Sen's Fortress
            [1500] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Forteresse de Sen",
                ["GERMAN"] = "Sens Festung",
                ["ITALIAN"] = "Fortezza di Sen",
                ["JAPANESE"] = "センの古城",
                ["KOREAN"] = "센의 고성",
                ["NSPANISH"] = "Fortaleza de Sen",
                ["POLISH"] = "Forteca Sena",
                ["PORTUGUESE"] = "Fortaleza de Sen",
                ["RUSSIAN"] = "Крепость Сена",
                ["SCHINESE"] = "赛恩古城",
                ["SPANISH"] = "Fortaleza de Sen",
                ["TCHINESE"] = "賽恩古城",
            },
            // Anor Londo
            [1510] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Anor Londo",
                ["GERMAN"] = "Anor Londo",
                ["ITALIAN"] = "Anor Londo",
                ["JAPANESE"] = "アノール・ロンド",
                ["KOREAN"] = "아노르 론도",
                ["NSPANISH"] = "Anor Londo",
                ["POLISH"] = "Anor Londo",
                ["PORTUGUESE"] = "Anor Londo",
                ["RUSSIAN"] = "Анор-Лондо",
                ["SCHINESE"] = "亚诺尔隆德",
                ["SPANISH"] = "Anor Londo",
                ["TCHINESE"] = "亞諾爾隆德",
            },
            // The Duke's Archives
            [1700] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Les Archives du Duc",
                ["GERMAN"] = "Archiv des Herzogs",
                ["ITALIAN"] = "Archivi del Duca",
                ["JAPANESE"] = "公爵の書庫",
                ["KOREAN"] = "공작의 서고",
                ["NSPANISH"] = "Los Archivos del Duque",
                ["POLISH"] = "Archiwa książęce",
                ["PORTUGUESE"] = "A Biblioteca do Duque",
                ["RUSSIAN"] = "Архивы Герцога",
                ["SCHINESE"] = "公爵书库",
                ["SPANISH"] = "Los Archivos del duque",
                ["TCHINESE"] = "公爵書庫",
            },
            // Northern Undead Asylum
            [1810] = new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["FRENCH"] = "Refuge Nord des Mort-vivants",
                ["GERMAN"] = "Nördliches Asyl der Untoten",
                ["ITALIAN"] = "Rifugio dei Non Morti",
                ["JAPANESE"] = "北の不死院",
                ["KOREAN"] = "북방의 불사자 수용소",
                ["NSPANISH"] = "Refugio de los no muertos norte",
                ["POLISH"] = "Północny Azyl Nieumarłych",
                ["PORTUGUESE"] = "Asilo dos Mortos-vivos do Norte",
                ["RUSSIAN"] = "Северное Прибежище Нежити",
                ["SCHINESE"] = "北方不死院",
                ["SPANISH"] = "Refugio de los no muertos",
                ["TCHINESE"] = "北方不死院",
            },
        };

        public static string RelativePath(string language) => $"msg/{language}/menu.msgbnd.dcx";

        /// <summary>The place name the game itself uses in that language for a FogMod start; the FogMod name when the start or the language is not known.</summary>
        public static string PlaceName(string language, string startName)
        {
            return StartPlaceNameIds.TryGetValue(startName ?? string.Empty, out int id)
                && PlaceNames.TryGetValue(id, out IReadOnlyDictionary<string, string> names)
                && names.TryGetValue(language, out string name)
                ? name
                : startName;
        }

        /// <summary>
        /// The four texts for one language. English is FogMod's own wording (GameDataWriter), so the English file written here equals the one FogMod
        /// writes when English is the request's language. A language folder this table does not know gets the English wording too.
        /// </summary>
        public static IReadOnlyDictionary<int, string> Texts(string language, string startName, bool jailIsFixed)
        {
            if (!PhrasesByLanguage.TryGetValue(language ?? string.Empty, out Phrases phrases))
            {
                return new SortedDictionary<int, string>
                {
                    [ReturnToStartId] = $"Return to {startName}",
                    [SealedId] = "Sealed in New Londo Ruins",
                    [OnlineWarningId] = "Fog Gate Randomizer breaks when online.\nChange Launch setting in Network settings and then reload.",
                    [JailId] = jailIsFixed ? "Go to jail" : "Go to jail (randomized warp)",
                };
            }
            return new SortedDictionary<int, string>
            {
                [ReturnToStartId] = string.Format(phrases.ReturnPattern, PlaceName(language, startName)),
                [SealedId] = phrases.Sealed,
                [OnlineWarningId] = phrases.OnlineWarning,
                [JailId] = jailIsFixed ? phrases.Jail : phrases.JailRandomized,
            };
        }

        /// <summary>
        /// Registers one deferred write per other game language whose menu file is present in staging. Deferred like every FogMod write, so a dry run
        /// writes nothing and the host hashes these files with the rest of its output.
        /// </summary>
        public static void Defer(FogHostHooks hooks, string stagingDirectory, string requestLanguage, string startName, bool jailIsFixed)
        {
            foreach (string language in GameLanguages)
            {
                if (string.Equals(language, requestLanguage, StringComparison.Ordinal)) continue;
                string path = Path.Combine(stagingDirectory, "msg", language, "menu.msgbnd.dcx");
                if (!File.Exists(path)) continue;
                IReadOnlyDictionary<int, string> texts = Texts(language, startName, jailIsFixed);
                hooks.Defer($@"msg\{language}\menu.msgbnd.dcx", () =>
                {
                    Console.WriteLine($"Writing messages to {path}");
                    Write(path, texts);
                });
            }
        }

        /// <summary>Sets the entries in the file's <c>Event_text_</c> and writes the archive back in place, the way FogMod writes its own language file.</summary>
        public static void Write(string path, IReadOnlyDictionary<int, string> texts)
        {
            var editor = new GameEditor(FromGame.DS1R);
            Dictionary<string, FMG> fmgs = editor.LoadBnd(path, (data, name) => name == EventTextFmg ? FMG.Read(data) : null);
            if (!fmgs.TryGetValue(EventTextFmg, out FMG eventText))
                throw new InvalidDataException($"{path} has no {EventTextFmg} text file.");
            foreach (KeyValuePair<int, string> text in texts) eventText[text.Key] = text.Value;
            editor.OverrideBndRel(path, path, fmgs, fmg => fmg.Write());

            // SoulsIds prints a failed archive write instead of throwing, so what was written is read back.
            FMG written = editor.LoadBnd(path, (data, name) => name == EventTextFmg ? FMG.Read(data) : null)[EventTextFmg];
            foreach (KeyValuePair<int, string> text in texts)
            {
                if (!string.Equals(written[text.Key], text.Value, StringComparison.Ordinal))
                    throw new InvalidDataException($"{path}: text {text.Key} was not written.");
            }
        }
    }
}
