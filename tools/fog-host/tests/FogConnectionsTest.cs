using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using FogMod;
using static FogMod.AnnotationData;

namespace FogHost.Tests
{
    /// <summary>
    /// The public Fog connection list (docs/HINT_SHEET.md, "World / Fog"): which gate leads where, read from the accepted graph. It must be the connections and nothing of the route
    /// (that is the solver witness, internal QA only), independent of the order the graph holds its nodes in, and written for every accepted graph, not only in internal QA.
    /// </summary>
    internal static class FogConnectionsTest
    {
        private static Graph NewGraph(IEnumerable<string> areas)
        {
            var graph = new Graph { graph = new Dictionary<string, Graph.Node>(StringComparer.Ordinal) };
            foreach (string area in areas) graph.graph[area] = new Graph.Node { Area = area };
            return graph;
        }

        /// <summary>Two sides of one gate, connected crosswise (the pair of a randomized or fixed two-way gate).</summary>
        private static void ConnectTwoWay(Graph graph, string first, string second, string name, string textFirst, string textSecond, bool isFixed)
        {
            var exitFirst = new Graph.Edge { Type = Graph.EdgeType.Exit, From = first, Side = new Side { Area = first }, Name = name, Text = textFirst, IsFixed = isFixed };
            var entranceFirst = new Graph.Edge { Type = Graph.EdgeType.Entrance, To = first, Side = new Side { Area = first }, Name = name, Text = textFirst, IsFixed = isFixed };
            var exitSecond = new Graph.Edge { Type = Graph.EdgeType.Exit, From = second, Side = new Side { Area = second }, Name = name, Text = textSecond, IsFixed = isFixed };
            var entranceSecond = new Graph.Edge { Type = Graph.EdgeType.Entrance, To = second, Side = new Side { Area = second }, Name = name, Text = textSecond, IsFixed = isFixed };
            exitFirst.Pair = entranceFirst; entranceFirst.Pair = exitFirst;
            exitSecond.Pair = entranceSecond; entranceSecond.Pair = exitSecond;
            graph.graph[first].To.Add(exitFirst); graph.graph[first].From.Add(entranceFirst);
            graph.graph[second].To.Add(exitSecond); graph.graph[second].From.Add(entranceSecond);
            graph.connect(exitSecond, entranceFirst);
        }

        private static void ConnectOneWay(Graph graph, string from, string to, string name, string text)
        {
            var exit = new Graph.Edge { Type = Graph.EdgeType.Exit, From = from, Side = new Side { Area = from }, Name = name, Text = text };
            var entrance = new Graph.Edge { Type = Graph.EdgeType.Entrance, To = to, Side = new Side { Area = to }, Name = name, Text = text };
            graph.graph[from].To.Add(exit);
            graph.graph[to].From.Add(entrance);
            graph.connect(exit, entrance);
        }

        private static void ConnectInMap(Graph graph, string from, string to)
        {
            var exit = new Graph.Edge { Type = Graph.EdgeType.Exit, From = from, Side = new Side { Area = from }, Text = "in map", IsFixed = true };
            var entrance = new Graph.Edge { Type = Graph.EdgeType.Entrance, To = to, Side = new Side { Area = to }, Text = "in map", IsFixed = true };
            graph.graph[from].To.Add(exit);
            graph.graph[to].From.Add(entrance);
            graph.connect(exit, entrance);
        }

        private static Graph Build(bool reversed)
        {
            string[] areas = { "alpha", "beta", "gamma", "delta", "omega" };
            Graph graph = NewGraph(reversed ? areas.Reverse() : areas);
            var steps = new List<Action>
            {
                () => ConnectTwoWay(graph, "alpha", "beta", "o1000_0000", "To Beta", "To Alpha", false),
                () => ConnectOneWay(graph, "gamma", "delta", "drop_1", "Drop to Delta"),
                () => ConnectTwoWay(graph, "beta", "gamma", "o2000_0000", "Fixed door", "Fixed door", true),
                () => ConnectInMap(graph, "delta", "omega"),
            };
            if (reversed) steps.Reverse();
            foreach (Action step in steps) step();
            return graph;
        }

        public static void VerifyConnectionsOfASyntheticGraph()
        {
            FogConnections.ConnectionDto[] connections = FogConnections.Build(Build(reversed: false));
            if (connections.Length != 3)
                throw new InvalidOperationException($"Expected 3 records (one per two-way gate, one per one-way gate, no unnamed map traversal), got {connections.Length}.");

            FogConnections.ConnectionDto randomized = connections.Single(c => c.From.Id == "o1000_0000");
            if (!randomized.TwoWay || randomized.Fixed) throw new InvalidOperationException("A shuffled two-way gate is TwoWay and not Fixed.");
            if (randomized.From.Area != "alpha" || randomized.To.Area != "beta") throw new InvalidOperationException("A two-way pair is reported once, in the direction whose key sorts first.");
            if (randomized.From.Text != "To Beta" || randomized.To.Text != "To Alpha") throw new InvalidOperationException("Each side carries its own informational text.");

            FogConnections.ConnectionDto oneWay = connections.Single(c => c.From.Id == "drop_1");
            if (oneWay.TwoWay || oneWay.Fixed || oneWay.From.Area != "gamma" || oneWay.To.Area != "delta") throw new InvalidOperationException("A one-way link is reported as it is, not as two-way.");

            FogConnections.ConnectionDto fixedGate = connections.Single(c => c.From.Id == "o2000_0000");
            if (!fixedGate.TwoWay || !fixedGate.Fixed) throw new InvalidOperationException("A fixed gate is flagged Fixed.");

            string[] keys = connections.Select(c => string.Join("\u0001", c.From.Area, c.From.Id, c.To.Area, c.To.Id)).ToArray();
            if (!keys.SequenceEqual(keys.OrderBy(key => key, StringComparer.Ordinal), StringComparer.Ordinal)) throw new InvalidOperationException("Records must be in ordinal order of their stable ids.");
        }

        public static void VerifyOrderOfTheGraphDoesNotMatter()
        {
            byte[] forward = FogConnections.Serialize(FogConnections.Build(Build(reversed: false)));
            byte[] backward = FogConnections.Serialize(FogConnections.Build(Build(reversed: true)));
            if (!forward.SequenceEqual(backward)) throw new InvalidOperationException("The list must not depend on the order the graph happens to be built or enumerated in.");
        }

        public static void VerifyNothingOfTheRouteIsWritten()
        {
            string json = Encoding.UTF8.GetString(FogConnections.Serialize(FogConnections.Build(Build(reversed: false)))).ToLowerInvariant();
            foreach (string forbidden in new[] { "cost", "scaling", "distance", "route", "witness", "predecessor", "reach", "order", "expr", "condition", "key", "boss" })
                if (json.Contains(forbidden, StringComparison.Ordinal)) throw new InvalidOperationException($"The public connection list must not carry '{forbidden}'.");
            if (!json.StartsWith("{\"format\":\"ds1tr-fog-connections\",\"schemaversion\":1,", StringComparison.Ordinal))
                throw new InvalidOperationException("The document starts with its format and schema version.");
        }

        /// <summary>Unlike the witness, the list is written for every accepted graph: the call is not behind the internal QA switch, and it comes after the validators and before game data.</summary>
        public static void VerifyItIsWrittenWithoutInternalQa(string repositoryRoot)
        {
            string runner = File.ReadAllText(Path.Combine(repositoryRoot, "tools", "fog-host", "src", "HostRunner.cs"));
            int call = runner.IndexOf("            WriteFogConnections(request, graph);", StringComparison.Ordinal);
            if (call < 0) throw new InvalidOperationException("HostRunner must write the Fog connection list.");
            string line = runner.Substring(runner.LastIndexOf('\n', call - 1) + 1, runner.IndexOf('\n', call) - runner.LastIndexOf('\n', call - 1) - 1);
            if (line.Contains("InternalQa", StringComparison.Ordinal)) throw new InvalidOperationException("The public connection list must not depend on internal QA.");
            int validation = runner.IndexOf("StartReachabilityValidator.Validate(opt, graph, witnessObserver)", StringComparison.Ordinal);
            int boss = runner.IndexOf("BossProgressionValidator.ValidatePostBossRoutes(opt, graph, ann)", StringComparison.Ordinal);
            int write = runner.IndexOf("Enter(\"write-game-data\"", StringComparison.Ordinal);
            if (validation < 0 || boss < 0 || write < 0 || call < validation || call < boss || call > write)
                throw new InvalidOperationException("The list is read from the accepted graph: after every validator and before game data is written.");
            if (!runner.Contains("generation is unaffected", StringComparison.Ordinal) || !runner.Contains("The Fog connection list could not be written", StringComparison.Ordinal))
                throw new InvalidOperationException("A failure to write the list must be logged and never fail generation.");
        }
    }
}
