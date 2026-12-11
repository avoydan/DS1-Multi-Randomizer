namespace QaTelemetry;

/// <summary>
/// Where the owner-only QA material lives: the <c>.workspace/qa</c> folder of the project checkout (git-ignored). The location is never written into
/// the source: it is the environment variable <c>DS1TR_QA_WORKSPACE</c> (the full path of the <c>qa</c> folder) or, without it, the nearest
/// <c>.workspace/qa</c> found by walking up from the tool's own folder. The same files and the same policy checks as before apply to whatever path this resolves to.
/// </summary>
public static class QaWorkspace
{
    public const string EnvironmentVariable = "DS1TR_QA_WORKSPACE";

    private static readonly Lazy<string> RootPath = new(Resolve);

    /// <summary>The normalized full path of the <c>qa</c> folder.</summary>
    public static string Root => RootPath.Value;

    public static string Combine(params string[] parts) => Path.GetFullPath(Path.Combine([Root, .. parts]));

    private static string Resolve()
    {
        string? configured = Environment.GetEnvironmentVariable(EnvironmentVariable);
        if (!string.IsNullOrWhiteSpace(configured))
        {
            if (!Path.IsPathFullyQualified(configured))
                throw new QaTelemetryException("QA_WORKSPACE_INVALID", EnvironmentVariable + " must be a full path.");
            return Path.GetFullPath(configured);
        }
        for (DirectoryInfo? directory = new(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            string candidate = Path.Combine(directory.FullName, ".workspace", "qa");
            if (Directory.Exists(candidate)) return Path.GetFullPath(candidate);
        }
        throw new QaTelemetryException("QA_WORKSPACE_NOT_FOUND",
            "No .workspace/qa folder was found above the tool. Set " + EnvironmentVariable + " to the full path of the qa folder of the project.");
    }
}
