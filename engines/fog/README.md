# Fog engine integration point

FogMod (Apache-2.0) runs inside FogHost (`tools/fog-host`), a headless .NET 8 host that
compiles the pinned FogMod engine sources (commit `6e6dc78`, the last working DS1R
revision) — never FogMod's WinForms UI or CLI.

The backend invokes `FogHost.exe generate --request <json> --response <json>` through
`apps/backend/src/adapters/fogHostProcess.ts`. The engine status probe looks for:

- `tools/fog-host/FogHost.csproj`
- `tools/fog-host/bin/Release/net8.0/FogHost.exe`

The application needs no external Fog data folder: the inputs are rebuilt locally from the
player's own game and the bundled, unmodified `fog.txt` (`docs/FOG_DATA_PROVENANCE.md`). The former
`DS1TR_FOG_DATA_ROOT` override was removed from the application in 1.0.0; only the C# test
harness of FogHost still reads it. See `tools/fog-host/README.md` and `docs/FOGHOST_INTEGRATION.md`.
