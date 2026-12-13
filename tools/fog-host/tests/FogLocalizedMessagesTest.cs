using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using FogHost;
using SoulsFormats;

namespace FogHost.Tests
{
    /// <summary>
    /// The four Fog texts in every game language (FogLocalizedMessages). The table test needs no data. The file test needs a clean game copy
    /// (DS1TR_PRISTINE_DSR_ROOT): it only reads the copy and writes into the test scratch folder.
    /// </summary>
    public static class FogLocalizedMessagesTest
    {
        /// <summary>
        /// The recorded golden hashes of the menu file FogMod itself writes for the default start: its English wording in the ENGLISH folder and in the
        /// POLISH folder (apps/backend/fixtures/golden). The writer here must produce the same bytes from the same input.
        /// </summary>
        private const string GoldenEnglishMenuSha256 = "864227749930912f55d0495e1a5c485de1181e0866160434d996b5bb67b58e7d";
        private const string GoldenPolishFolderEnglishTextSha256 = "08bc33b5c71d6e46d496e7bdfc95cbda4b48e7518d7410554ce79266cea48865";
        private const string DefaultStart = "Asylum";
        private const int WidestLine = 60;

        public static void VerifyTable(string repoRoot)
        {
            IReadOnlyList<string> languages = FogLocalizedMessages.GameLanguages;
            Check(languages.Count == 13 && languages.Distinct(StringComparer.Ordinal).Count() == 13, "there are 13 game languages");
            Check(languages.SequenceEqual(languages.OrderBy(name => name, StringComparer.Ordinal)), "the game languages are in ordinal order");

            // English is FogMod's own wording, character for character.
            IReadOnlyDictionary<int, string> english = FogLocalizedMessages.Texts("ENGLISH", "Firelink Shrine", true);
            Check(english.Count == 4, "four texts");
            Check(english[FogLocalizedMessages.ReturnToStartId] == "Return to Firelink Shrine", "English return text");
            Check(english[FogLocalizedMessages.SealedId] == "Sealed in New Londo Ruins", "English sealed text");
            Check(english[FogLocalizedMessages.OnlineWarningId] == "Fog Gate Randomizer breaks when online.\nChange Launch setting in Network settings and then reload.", "English online warning");
            Check(english[FogLocalizedMessages.JailId] == "Go to jail", "English jail text");
            Check(FogLocalizedMessages.Texts("ENGLISH", "Firelink Shrine", false)[FogLocalizedMessages.JailId] == "Go to jail (randomized warp)", "English randomized jail text");
            Check(FogLocalizedMessages.Texts("KLINGON", "Depths", true)[FogLocalizedMessages.ReturnToStartId] == "Return to Depths", "an unknown language folder gets the English wording");

            // Every start FogMod can name: the project catalog, the upstream annotation file and the default start.
            var starts = new SortedSet<string>(StringComparer.Ordinal) { DefaultStart };
            starts.UnionWith(FogProjectAnnotationPolicy.CustomStarts.Select(start => start.DisplayName));
            starts.UnionWith(UpstreamStartNames(Path.Combine(repoRoot, "tools", "fog-host", "upstream", "fog.txt")));
            Check(starts.Count >= 17, $"start names were collected ({starts.Count})");
            foreach (string start in starts)
                Check(FogLocalizedMessages.StartPlaceNameIds.ContainsKey(start), $"start '{start}' has a place name");

            foreach (string language in languages.Where(name => name != FogLocalizedMessages.English))
            {
                foreach (bool jailIsFixed in new[] { true, false })
                {
                    foreach (string start in starts)
                    {
                        IReadOnlyDictionary<int, string> texts = FogLocalizedMessages.Texts(language, start, jailIsFixed);
                        Check(texts.Keys.SequenceEqual(new[] { 15000280, 15000281, 15000282, 15000283 }), $"{language}: exactly the four Fog text ids");
                        string place = FogLocalizedMessages.PlaceName(language, start);
                        Check(!string.IsNullOrWhiteSpace(place), $"{language}: place name of '{start}'");
                        string back = texts[FogLocalizedMessages.ReturnToStartId];
                        Check(back.Contains(place, StringComparison.Ordinal) && back.Length > place.Length && !back.Contains("{0}", StringComparison.Ordinal),
                            $"{language}: the return text names the place ('{back}')");
                        foreach (KeyValuePair<int, string> text in texts)
                        {
                            Check(!string.IsNullOrWhiteSpace(text.Value) && !text.Value.Contains('\r') && text.Value.Trim() == text.Value, $"{language}/{text.Key}: clean text");
                            if (text.Key != FogLocalizedMessages.ReturnToStartId)
                                Check(text.Value.Split('\n').All(line => line.Length <= WidestLine), $"{language}/{text.Key}: no line over {WidestLine} characters");
                            Check(text.Value != english[text.Key], $"{language}/{text.Key}: worded in the language, not in English");
                        }
                        Check(texts[FogLocalizedMessages.OnlineWarningId].StartsWith("Fog Gate Randomizer", StringComparison.Ordinal), $"{language}: the warning names the randomizer");
                    }
                }
                Check(FogLocalizedMessages.Texts(language, DefaultStart, true)[FogLocalizedMessages.JailId] != FogLocalizedMessages.Texts(language, DefaultStart, false)[FogLocalizedMessages.JailId],
                    $"{language}: the randomized jail warp has its own text");
                Check(FogLocalizedMessages.PlaceName(language, "Somewhere Else") == "Somewhere Else", $"{language}: an unknown start keeps its FogMod name");
            }
            // The two Spanish folders and the two Chinese folders are separate game texts with separate place names.
            Check(FogLocalizedMessages.PlaceName("SPANISH", "Firelink Shrine") != FogLocalizedMessages.PlaceName("NSPANISH", "Firelink Shrine"), "Spain and Latin America keep their own place names");
            Check(FogLocalizedMessages.PlaceName("SCHINESE", "Firelink Shrine") != FogLocalizedMessages.PlaceName("TCHINESE", "Firelink Shrine"), "Simplified and Traditional Chinese keep their own place names");
        }

        public static void VerifyWrittenFiles(string pristineRoot, string scratch)
        {
            IReadOnlyList<string> languages = FogLocalizedMessages.GameLanguages;

            // 1. The request's language is ENGLISH (the default): twelve other files are written, the English one is not touched here.
            string staging = Stage(pristineRoot, Path.Combine(scratch, "localized-english"), languages);
            var hooks = new FogHostHooks();
            FogLocalizedMessages.Defer(hooks, staging, "ENGLISH", DefaultStart, true);
            Check(hooks.Deferred.Select(write => write.Path).SequenceEqual(languages.Where(name => name != "ENGLISH").Select(name => $@"msg\{name}\menu.msgbnd.dcx")),
                "one deferred write per other language, none for the request's language");
            Check(languages.All(name => Sha256(Menu(staging, name)) == Sha256(Menu(pristineRoot, name))), "nothing is written before the deferred writes run");
            foreach ((_, Action write) in hooks.Deferred) write();
            Check(Sha256(Menu(staging, "ENGLISH")) == Sha256(Menu(pristineRoot, "ENGLISH")), "the file of the request's language is left to FogMod");
            Check(Directory.GetFiles(staging, "*", SearchOption.AllDirectories).Length == languages.Count, "no extra file (backup or temporary) is left in staging");

            foreach (string language in languages.Where(name => name != "ENGLISH"))
            {
                IReadOnlyDictionary<int, string> expected = FogLocalizedMessages.Texts(language, DefaultStart, true);
                BND3 before = BND3.Read(Menu(pristineRoot, language));
                BND3 after = BND3.Read(Menu(staging, language));
                Check(before.Files.Count == after.Files.Count, $"{language}: same number of text files in the archive");
                for (int index = 0; index < before.Files.Count; index++)
                {
                    BinderFile was = before.Files[index];
                    BinderFile now = after.Files[index];
                    Check(was.Name == now.Name && was.ID == now.ID && was.Flags == now.Flags, $"{language}: archive entry {index} keeps its name, id and flags");
                    if (!Path.GetFileName(was.Name).StartsWith(FogLocalizedMessages.EventTextFmg, StringComparison.Ordinal))
                    {
                        Check(was.Bytes.AsSpan().SequenceEqual(now.Bytes), $"{language}: {was.Name} is unchanged");
                        continue;
                    }
                    Dictionary<int, string> old = FMG.Read(was.Bytes).Entries.ToDictionary(entry => entry.ID, entry => entry.Text);
                    Dictionary<int, string> written = FMG.Read(now.Bytes).Entries.ToDictionary(entry => entry.ID, entry => entry.Text);
                    Check(expected.Keys.All(id => !old.ContainsKey(id)), $"{language}: the game has none of the four Fog texts (the cause of the placeholder)");
                    Check(old.All(entry => written.TryGetValue(entry.Key, out string text) && text == entry.Value), $"{language}: every text of the game is kept");
                    Check(written.Count == old.Count + expected.Count, $"{language}: exactly four texts are added");
                    Check(expected.All(entry => written[entry.Key] == entry.Value), $"{language}: the four texts are the expected ones");
                }
            }

            // 2. Deterministic: a second run on a fresh copy gives the same bytes.
            string again = Stage(pristineRoot, Path.Combine(scratch, "localized-english-again"), languages);
            var hooksAgain = new FogHostHooks();
            FogLocalizedMessages.Defer(hooksAgain, again, "ENGLISH", DefaultStart, true);
            foreach ((_, Action write) in hooksAgain.Deferred) write();
            Check(languages.All(name => Sha256(Menu(staging, name)) == Sha256(Menu(again, name))), "two runs write the same bytes");

            // 3. The request's language is POLISH: POLISH is left to FogMod, ENGLISH is written here with FogMod's wording.
            string polish = Stage(pristineRoot, Path.Combine(scratch, "localized-polish"), languages);
            var hooksPolish = new FogHostHooks();
            FogLocalizedMessages.Defer(hooksPolish, polish, "POLISH", DefaultStart, true);
            Check(hooksPolish.Deferred.Count == 12 && hooksPolish.Deferred.All(write => !write.Path.Contains("POLISH", StringComparison.Ordinal)), "POLISH as the request's language is left to FogMod");
            foreach ((_, Action write) in hooksPolish.Deferred) write();
            Check(Sha256(Menu(polish, "POLISH")) == Sha256(Menu(pristineRoot, "POLISH")), "the POLISH file is not written here");
            Check(languages.Where(name => name != "POLISH" && name != "ENGLISH").All(name => Sha256(Menu(polish, name)) == Sha256(Menu(staging, name))),
                "the other languages do not depend on the request's language");

            // 4. Same bytes as FogMod's own writer: its English wording written here gives the recorded golden hash of FogMod's file, in both folders the goldens cover.
            string golden = Stage(pristineRoot, Path.Combine(scratch, "localized-golden"), new[] { "ENGLISH", "POLISH" });
            var matches = new List<string>();
            foreach (bool jailIsFixed in new[] { true, false })
            {
                foreach ((string folder, string expectedSha) in new[] { ("ENGLISH", GoldenEnglishMenuSha256), ("POLISH", GoldenPolishFolderEnglishTextSha256) })
                {
                    string target = Path.Combine(golden, $"{folder}-{jailIsFixed}.msgbnd.dcx");
                    File.Copy(Menu(pristineRoot, folder), target);
                    FogLocalizedMessages.Write(target, FogLocalizedMessages.Texts("ENGLISH", DefaultStart, jailIsFixed));
                    if (Sha256(target) == expectedSha) matches.Add($"{folder}/jailIsFixed={jailIsFixed}");
                }
            }
            Console.WriteLine($"Byte-identical to FogMod's recorded file: {string.Join(", ", matches)}");
            Check(matches.Count == 2 && matches.Any(match => match.StartsWith("ENGLISH/", StringComparison.Ordinal)) && matches.Any(match => match.StartsWith("POLISH/", StringComparison.Ordinal)),
                $"the writer reproduces FogMod's recorded menu file in the ENGLISH and the POLISH folder (matched: {string.Join(", ", matches)})");
            Check(Sha256(Menu(polish, "ENGLISH")) == Sha256(Path.Combine(golden, "ENGLISH-True.msgbnd.dcx")),
                "with another request language the ENGLISH file is the one FogMod writes for English");
        }

        private static IEnumerable<string> UpstreamStartNames(string annotationFile)
        {
            bool inside = false;
            foreach (string line in File.ReadLines(annotationFile))
            {
                if (line.StartsWith("CustomStarts:", StringComparison.Ordinal)) { inside = true; continue; }
                if (!inside) continue;
                if (line.Length > 0 && !char.IsWhiteSpace(line[0]) && line[0] != '-' && line[0] != '#') yield break;
                Match match = Regex.Match(line, @"^- Name:\s*(.+?)\s*(#.*)?$");
                if (match.Success) yield return match.Groups[1].Value;
            }
        }

        private static string Stage(string pristineRoot, string staging, IEnumerable<string> languages)
        {
            foreach (string language in languages)
            {
                string target = Menu(staging, language);
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(Menu(pristineRoot, language), target);
            }
            Directory.CreateDirectory(staging);
            return staging;
        }

        private static string Menu(string root, string language) => Path.Combine(root, "msg", language, "menu.msgbnd.dcx");

        private static string Sha256(string path) => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path))).ToLowerInvariant();

        private static void Check(bool condition, string message)
        {
            if (!condition) throw new Exception(message);
        }
    }
}
