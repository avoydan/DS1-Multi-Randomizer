using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using FogMod;
using static FogMod.Graph;

namespace FogHost
{
    /// <summary>
    /// The public Fog connection list of ONE accepted Fog graph (docs/HINT_SHEET.md, "World / Fog"). It answers a single question a player may reveal on purpose: which gate leads where.
    ///
    /// It is a different thing from the solver witness (docs/SOLVER_WITNESS.md, internal QA only): that one is a proof of a route to Gwyn (predecessor tree, the order the solver reached
    /// each area, what each step needed). This one is only the CONNECTIONS themselves, as the connected graph holds them, and carries none of that:
    /// no distance, cost, scaling, solver order, reachability or key / boss dependency, and it is written in a canonical order (by stable ids) that says nothing about the route.
    ///
    /// It is read from the final graph the validators have already accepted, after the search and before any game data is written; it changes nothing about the search, the graph or the
    /// files (same seed, same world, same bytes). Gates with no name of their own (the unnamed "in map" traversals of the vanilla map, which are not fog gates or warps) are not listed.
    /// </summary>
    public static class FogConnections
    {
        public const string Format = "ds1tr-fog-connections";
        public const int SchemaVersion = 1;
        public const string FileName = "fog-connections.json";

        /// <summary>One side of a connection: the area, the gate's own id (FogMod's entrance name) and FogMod's informational text for it, when it has one.</summary>
        public sealed record GateDto(string Area, string Id, string Text);

        /// <summary>
        /// A connection read from <c>From</c> to <c>To</c>. <c>TwoWay</c>: the same gate can also be crossed the other way and that way is connected back (one record stands for both directions).
        /// <c>Fixed</c>: the connection is part of the fixed world and was not shuffled.
        /// </summary>
        public sealed record ConnectionDto(GateDto From, GateDto To, bool TwoWay, bool Fixed);

        public sealed record DocumentDto(string Format, int SchemaVersion, ConnectionDto[] Connections);

        private static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions
        {
            WriteIndented = false,
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        };

        private static string Key(ConnectionDto c) => string.Join("\u0001", c.From.Area, c.From.Id ?? "", c.To.Area, c.To.Id ?? "");

        private static ConnectionDto Make(Edge exit, Edge entrance, bool twoWay) => new ConnectionDto(
            new GateDto(exit.From, exit.Name, exit.Text),
            new GateDto(entrance.To, entrance.Name, entrance.Text),
            twoWay, exit.IsFixed);

        /// <summary>
        /// The connections of a connected graph, one record per directed connection, a two-way pair as one record (the direction whose key sorts first), in ordinal order of
        /// (source area, source gate, destination area, destination gate). Independent of the order the graph happens to hold its nodes and edges in.
        /// </summary>
        public static ConnectionDto[] Build(Graph graph)
        {
            var chosen = new Dictionary<string, ConnectionDto>(StringComparer.Ordinal);
            foreach (Node node in graph.graph.Values)
            {
                foreach (Edge exit in node.To)
                {
                    if (exit.Type != EdgeType.Exit || exit.Link == null) continue;
                    Edge entrance = exit.Link;
                    // A traversal with no gate of its own on either side is the vanilla map, not a fog gate or a warp.
                    if (exit.Name == null && entrance.Name == null) continue;
                    Edge reverse = entrance.Pair;
                    bool twoWay = reverse != null && exit.Pair != null && reverse.Link != null && reverse.Link == exit.Pair;
                    ConnectionDto forward = Make(exit, entrance, twoWay);
                    ConnectionDto representative = forward;
                    if (twoWay)
                    {
                        ConnectionDto back = Make(reverse, exit.Pair, true);
                        if (string.CompareOrdinal(Key(back), Key(forward)) < 0) representative = back;
                    }
                    chosen[Key(representative)] = representative;
                }
            }
            return chosen.OrderBy(entry => entry.Key, StringComparer.Ordinal).Select(entry => entry.Value).ToArray();
        }

        public static byte[] Serialize(ConnectionDto[] connections) =>
            Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new DocumentDto(Format, SchemaVersion, connections), JsonOptions) + "\n");
    }
}
