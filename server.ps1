param(
    [int]$Port = 8080
)

$ErrorActionPreference = 'Stop'
$rootDir = [System.IO.Path]::GetFullPath($PSScriptRoot)

$serverCode = @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

public class LocalPortfolioServer
{
    private readonly string _rootDir;
    private readonly string _projectsDir;
    private readonly string _modelsJsonPath;
    private readonly int _port;
    private readonly List<TcpListener> _listeners = new List<TcpListener>();
    private readonly CancellationTokenSource _cts = new CancellationTokenSource();
    private static readonly object _catalogLock = new object();
    private static readonly UTF8Encoding Utf8NoBom = new UTF8Encoding(false);

    private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        { ".html", "text/html; charset=utf-8" },
        { ".css",  "text/css; charset=utf-8" },
        { ".js",   "application/javascript; charset=utf-8" },
        { ".mjs",  "application/javascript; charset=utf-8" },
        { ".json", "application/json; charset=utf-8" },
        { ".glb",  "model/gltf-binary" },
        { ".gltf", "model/gltf+json; charset=utf-8" },
        { ".bin",  "application/octet-stream" },
        { ".svg",  "image/svg+xml" },
        { ".png",  "image/png" },
        { ".jpg",  "image/jpeg" },
        { ".jpeg", "image/jpeg" },
        { ".webp", "image/webp" },
        { ".ico",  "image/x-icon" },
        { ".mp3",  "audio/mpeg" },
        { ".ogg",  "audio/ogg" },
        { ".wav",  "audio/wav" },
        { ".m4a",  "audio/mp4" },
        { ".webm", "audio/webm" }
    };

    public LocalPortfolioServer(string rootDir, int port)
    {
        _rootDir = Path.GetFullPath(rootDir);
        _projectsDir = Path.Combine(_rootDir, "Projetos");
        _modelsJsonPath = Path.Combine(_rootDir, "models.json");
        _port = port;
    }

    public void Run()
    {
        int boundPort = _port;
        TcpListener ipv4 = null;

        for (int attempt = 0; attempt < 15; attempt++)
        {
            try
            {
                ipv4 = new TcpListener(IPAddress.Loopback, boundPort);
                ipv4.Start();
                break;
            }
            catch (SocketException)
            {
                ipv4 = null;
                boundPort++;
            }
        }

        if (ipv4 == null)
        {
            throw new InvalidOperationException("Nao foi possivel encontrar uma porta livre a partir de " + _port);
        }

        _listeners.Add(ipv4);

        try
        {
            var ipv6 = new TcpListener(IPAddress.IPv6Loopback, boundPort);
            ipv6.Start();
            _listeners.Add(ipv6);
        }
        catch
        {
            // IPv6 loopback optional
        }

        Console.WriteLine("Servidor local iniciado em http://localhost:" + boundPort + "/");
        Console.WriteLine("Modo Dev disponivel em http://localhost:" + boundPort + "/?dev=1");
        Console.WriteLine("Diretorio raiz: " + _rootDir);
        Console.WriteLine("Pressione Ctrl+C para encerrar.");

        var tasks = new List<Task>();
        foreach (var listener in _listeners)
        {
            tasks.Add(AcceptLoopAsync(listener, _cts.Token));
        }

        Task.WaitAll(tasks.ToArray());
    }

    public void Stop()
    {
        _cts.Cancel();
        foreach (var listener in _listeners)
        {
            try { listener.Stop(); } catch { }
        }
    }

    private async Task AcceptLoopAsync(TcpListener listener, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TcpClient client = null;
            try
            {
                client = await listener.AcceptTcpClientAsync();
            }
            catch
            {
                if (ct.IsCancellationRequested) break;
                continue;
            }

            var acceptedClient = client;
            var _ = Task.Run(() => HandleClient(acceptedClient));
        }
    }

    private static int FindHeaderEnd(byte[] buffer, int length)
    {
        for (int i = 0; i <= length - 4; i++)
        {
            if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10)
            {
                return i;
            }
        }
        return -1;
    }

    private static bool ReadHttpRequest(NetworkStream stream, out string requestLine, out Dictionary<string, string> headers, out byte[] bodyBytes)
    {
        requestLine = null;
        headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        bodyBytes = new byte[0];

        var raw = new MemoryStream();
        var chunk = new byte[4096];
        int headerEnd = -1;

        while (headerEnd < 0)
        {
            int read = stream.Read(chunk, 0, chunk.Length);
            if (read <= 0) return false;
            raw.Write(chunk, 0, read);
            if (raw.Length > 65536) return false;

            var current = raw.ToArray();
            headerEnd = FindHeaderEnd(current, current.Length);
        }

        var allRead = raw.ToArray();
        var headerText = Encoding.ASCII.GetString(allRead, 0, headerEnd);
        var lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.None);
        if (lines.Length == 0 || string.IsNullOrWhiteSpace(lines[0])) return false;

        requestLine = lines[0];
        for (int i = 1; i < lines.Length; i++)
        {
            var line = lines[i];
            int colon = line.IndexOf(':');
            if (colon > 0)
            {
                var key = line.Substring(0, colon).Trim();
                var val = line.Substring(colon + 1).Trim();
                headers[key] = val;
            }
        }

        int contentLength = 0;
        string clVal;
        if (headers.TryGetValue("Content-Length", out clVal))
        {
            int.TryParse(clVal, out contentLength);
        }

        if (contentLength < 0 || contentLength > 1048576)
        {
            return false;
        }

        if (contentLength > 0)
        {
            int bodyStart = headerEnd + 4;
            int alreadyHave = Math.Max(0, allRead.Length - bodyStart);
            var bodyStream = new MemoryStream(contentLength);
            if (alreadyHave > 0)
            {
                bodyStream.Write(allRead, bodyStart, Math.Min(alreadyHave, contentLength));
            }
            while (bodyStream.Length < contentLength)
            {
                int remaining = contentLength - (int)bodyStream.Length;
                int read = stream.Read(chunk, 0, Math.Min(chunk.Length, remaining));
                if (read <= 0) break;
                bodyStream.Write(chunk, 0, read);
            }
            bodyBytes = bodyStream.ToArray();
        }

        return true;
    }

    private void HandleClient(TcpClient client)
    {
        using (client)
        {
            try
            {
                client.ReceiveTimeout = 10000;
                client.SendTimeout = 60000;

                using (var netStream = client.GetStream())
                {
                    string requestLine;
                    Dictionary<string, string> reqHeaders;
                    byte[] bodyBytes;
                    if (!ReadHttpRequest(netStream, out requestLine, out reqHeaders, out bodyBytes))
                    {
                        return;
                    }

                    var parts = requestLine.Split(' ');
                    if (parts.Length < 2)
                    {
                        WriteTextResponse(netStream, 400, "Bad Request", "400 Bad Request", false);
                        return;
                    }

                    var method = parts[0].ToUpperInvariant();
                    var rawTarget = parts[1];
                    var queryIndex = rawTarget.IndexOf('?');
                    var rawPath = queryIndex >= 0 ? rawTarget.Substring(0, queryIndex) : rawTarget;
                    string decodedPath;
                    try
                    {
                        decodedPath = Uri.UnescapeDataString(rawPath).Normalize(NormalizationForm.FormC);
                    }
                    catch
                    {
                        WriteTextResponse(netStream, 400, "Bad Request", "400 Bad Request", false);
                        return;
                    }
                    var isHead = method == "HEAD";

                    if (method == "OPTIONS")
                    {
                        WriteBytesResponse(
                            netStream,
                            204,
                            "No Content",
                            "text/plain; charset=utf-8",
                            new byte[0],
                            "Allow: GET, HEAD, POST, OPTIONS\r\n",
                            true
                        );
                        return;
                    }

                    if (method == "POST" && decodedPath == "/api/save-config")
                    {
                        HandleSaveConfig(netStream, bodyBytes);
                        return;
                    }

                    if (method != "GET" && method != "HEAD")
                    {
                        WriteTextResponse(netStream, 405, "Method Not Allowed", "405 Method Not Allowed", isHead);
                        return;
                    }

                    if (decodedPath == "/api/models")
                    {
                        var json = BuildModelsJson();
                        var jsonBytes = Utf8NoBom.GetBytes(json);
                        WriteBytesResponse(netStream, 200, "OK", "application/json; charset=utf-8", jsonBytes, "Cache-Control: no-store\r\n", isHead);
                        return;
                    }

                    if (decodedPath == "/" || string.IsNullOrWhiteSpace(decodedPath))
                    {
                        decodedPath = "/index.html";
                    }

                    var relPath = decodedPath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
                    var fullPath = Path.GetFullPath(Path.Combine(_rootDir, relPath));

                    var rootWithSep = _rootDir.EndsWith(Path.DirectorySeparatorChar.ToString())
                        ? _rootDir
                        : _rootDir + Path.DirectorySeparatorChar;

                    if (!fullPath.StartsWith(rootWithSep, StringComparison.OrdinalIgnoreCase))
                    {
                        WriteTextResponse(netStream, 403, "Forbidden", "403 Forbidden", isHead);
                        return;
                    }

                    if (!File.Exists(fullPath))
                    {
                        WriteTextResponse(netStream, 404, "Not Found", "404 Not Found", isHead);
                        return;
                    }

                    var ext = Path.GetExtension(fullPath);
                    string contentType;
                    if (!MimeTypes.TryGetValue(ext, out contentType))
                    {
                        contentType = "application/octet-stream";
                    }

                    var fileInfo = new FileInfo(fullPath);
                    var headers =
                        "HTTP/1.1 200 OK\r\n" +
                        "Content-Type: " + contentType + "\r\n" +
                        "Content-Length: " + fileInfo.Length + "\r\n" +
                        "Cache-Control: no-cache\r\n" +
                        "Connection: close\r\n\r\n";

                    var headerBytes = Encoding.ASCII.GetBytes(headers);
                    netStream.Write(headerBytes, 0, headerBytes.Length);

                    if (!isHead)
                    {
                        using (var fs = File.OpenRead(fullPath))
                        {
                            fs.CopyTo(netStream, 65536);
                        }
                    }

                    netStream.Flush();
                }
            }
            catch
            {
                // Ignore broken pipe / aborted client connections
            }
        }
    }

    private static string FormatDefaultDisplayName(string fileOrFolder)
    {
        if (string.IsNullOrWhiteSpace(fileOrFolder)) return "Projeto";
        string baseName = Path.GetFileNameWithoutExtension(fileOrFolder);
        baseName = baseName.Replace('_', ' ').Replace('-', ' ').Trim();
        while (baseName.Contains("  ")) baseName = baseName.Replace("  ", " ");
        if (baseName.Length == 0) return fileOrFolder;
        return char.ToUpper(baseName[0], CultureInfo.InvariantCulture) + baseName.Substring(1);
    }

    private static string ExtractFolderFromRelativePath(string relFile)
    {
        if (string.IsNullOrWhiteSpace(relFile)) return "";
        string norm = relFile.Replace('\\', '/').Trim().TrimStart('/');
        string[] segs = norm.Split('/');
        if (segs.Length >= 3 && segs[0].Equals("Projetos", StringComparison.OrdinalIgnoreCase))
        {
            return segs[1];
        }
        return "";
    }

    private static void AtomicWriteUtf8(string targetPath, string content)
    {
        var tempPath = targetPath + ".tmp";
        File.WriteAllText(tempPath, content, Utf8NoBom);
        if (File.Exists(targetPath))
        {
            File.Delete(targetPath);
        }
        File.Move(tempPath, targetPath);
    }

    private static FileInfo FindModelFileInFolder(string folderFullPath, string preferredFileName)
    {
        if (!Directory.Exists(folderFullPath)) return null;

        if (!string.IsNullOrWhiteSpace(preferredFileName) &&
            !preferredFileName.Contains("..") &&
            !preferredFileName.Contains("/") &&
            !preferredFileName.Contains("\\"))
        {
            var preferredPath = Path.Combine(folderFullPath, preferredFileName);
            if (File.Exists(preferredPath))
            {
                var pExt = Path.GetExtension(preferredPath);
                if (pExt.Equals(".glb", StringComparison.OrdinalIgnoreCase) ||
                    pExt.Equals(".gltf", StringComparison.OrdinalIgnoreCase))
                {
                    return new FileInfo(preferredPath);
                }
            }
        }

        var files = new List<FileInfo>();
        foreach (var path in Directory.GetFiles(folderFullPath))
        {
            var ext = Path.GetExtension(path);
            if (ext.Equals(".glb", StringComparison.OrdinalIgnoreCase) ||
                ext.Equals(".gltf", StringComparison.OrdinalIgnoreCase))
            {
                files.Add(new FileInfo(path));
            }
        }
        if (files.Count == 0) return null;
        files.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));
        return files[0];
    }

    private Dictionary<string, object> BuildProjectsCatalogObject()
    {
        var serializer = new JavaScriptSerializer();
        serializer.MaxJsonLength = 2097152;
        var modelEntries = new List<object>();

        if (Directory.Exists(_projectsDir))
        {
            var subdirs = new List<DirectoryInfo>(new DirectoryInfo(_projectsDir).GetDirectories());
            subdirs.Sort((a, b) => string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase));

            foreach (var dir in subdirs)
            {
                string folderName = dir.Name;
                string projetoJsonPath = Path.Combine(dir.FullName, "projeto.json");
                Dictionary<string, object> meta = null;

                if (File.Exists(projetoJsonPath))
                {
                    try
                    {
                        var metaText = File.ReadAllText(projetoJsonPath, Encoding.UTF8);
                        meta = serializer.DeserializeObject(metaText) as Dictionary<string, object>;
                    }
                    catch
                    {
                        meta = null;
                    }
                }

                string preferredModel = "";
                if (meta != null)
                {
                    if (meta.ContainsKey("arquivo") && meta["arquivo"] != null)
                        preferredModel = Convert.ToString(meta["arquivo"]).Trim();
                    else if (meta.ContainsKey("file") && meta["file"] != null)
                        preferredModel = Path.GetFileName(Convert.ToString(meta["file"]).Trim());
                }

                var modelFile = FindModelFileInFolder(dir.FullName, preferredModel);
                if (modelFile == null) continue;

                string id = folderName;
                if (meta != null && meta.ContainsKey("id") && meta["id"] != null)
                {
                    var candidateId = Convert.ToString(meta["id"]).Trim();
                    if (!string.IsNullOrWhiteSpace(candidateId)) id = candidateId;
                }

                string titulo = FormatDefaultDisplayName(modelFile.Name);
                if (meta != null)
                {
                    if (meta.ContainsKey("titulo") && meta["titulo"] != null && !string.IsNullOrWhiteSpace(Convert.ToString(meta["titulo"])))
                        titulo = Convert.ToString(meta["titulo"]).Trim();
                    else if (meta.ContainsKey("name") && meta["name"] != null && !string.IsNullOrWhiteSpace(Convert.ToString(meta["name"])))
                        titulo = Convert.ToString(meta["name"]).Trim();
                }

                var entry = new Dictionary<string, object>();
                entry["id"] = id;
                entry["folder"] = folderName;
                entry["titulo"] = titulo;
                entry["name"] = titulo;
                if (meta != null && meta.ContainsKey("subtitulo") && meta["subtitulo"] != null && !string.IsNullOrWhiteSpace(Convert.ToString(meta["subtitulo"])))
                {
                    entry["subtitulo"] = Convert.ToString(meta["subtitulo"]).Trim();
                }
                entry["arquivo"] = modelFile.Name;
                entry["file"] = "Projetos/" + folderName + "/" + modelFile.Name;
                entry["size"] = modelFile.Length;
                if (meta != null && meta.ContainsKey("fichaTecnica") && meta["fichaTecnica"] != null)
                {
                    entry["fichaTecnica"] = meta["fichaTecnica"];
                }
                if (meta != null && meta.ContainsKey("config") && meta["config"] != null)
                {
                    entry["config"] = meta["config"];
                }

                modelEntries.Add(entry);
            }
        }

        return new Dictionary<string, object> { { "models", modelEntries } };
    }

    private void HandleSaveConfig(NetworkStream netStream, byte[] bodyBytes)
    {
        try
        {
            var bodyText = Utf8NoBom.GetString(bodyBytes ?? new byte[0]);
            var serializer = new JavaScriptSerializer();
            serializer.MaxJsonLength = 2097152;
            var payload = serializer.DeserializeObject(bodyText) as Dictionary<string, object>;

            if (payload == null)
            {
                WriteJsonResponse(netStream, 400, "Bad Request", "{\"ok\":false,\"error\":\"Payload JSON invalido.\"}");
                return;
            }

            string folder = payload.ContainsKey("folder") && payload["folder"] != null ? Convert.ToString(payload["folder"]).Trim() : "";
            string idParam = payload.ContainsKey("id") && payload["id"] != null ? Convert.ToString(payload["id"]).Trim() : "";
            string fileParam = payload.ContainsKey("file") && payload["file"] != null ? Convert.ToString(payload["file"]).Trim() : "";
            string arquivoParam = payload.ContainsKey("arquivo") && payload["arquivo"] != null ? Convert.ToString(payload["arquivo"]).Trim() : "";
            var configObj = payload.ContainsKey("config") ? payload["config"] as Dictionary<string, object> : null;
            var fichaObj = payload.ContainsKey("fichaTecnica") ? payload["fichaTecnica"] as Dictionary<string, object> : null;

            if (string.IsNullOrWhiteSpace(folder))
            {
                folder = ExtractFolderFromRelativePath(fileParam);
            }
            if (string.IsNullOrWhiteSpace(folder) && !string.IsNullOrWhiteSpace(idParam))
            {
                folder = idParam;
            }

            if (string.IsNullOrWhiteSpace(folder) || folder.Contains("..") || folder.Contains("/") || folder.Contains("\\") || configObj == null)
            {
                WriteJsonResponse(netStream, 400, "Bad Request", "{\"ok\":false,\"error\":\"Campos 'folder' (ou 'file' em Projetos/) e 'config' obrigatorios.\"}");
                return;
            }

            var targetFolderFull = Path.GetFullPath(Path.Combine(_projectsDir, folder));
            var projectsRootWithSep = _projectsDir.EndsWith(Path.DirectorySeparatorChar.ToString())
                ? _projectsDir
                : _projectsDir + Path.DirectorySeparatorChar;

            if (!targetFolderFull.StartsWith(projectsRootWithSep, StringComparison.OrdinalIgnoreCase) || !Directory.Exists(targetFolderFull))
            {
                WriteJsonResponse(netStream, 404, "Not Found", "{\"ok\":false,\"error\":\"Subpasta de projeto nao encontrada em Projetos/.\"}");
                return;
            }

            string providedTitle = "";
            if (payload.ContainsKey("titulo") && payload["titulo"] != null)
                providedTitle = Convert.ToString(payload["titulo"]).Trim();
            else if (payload.ContainsKey("name") && payload["name"] != null)
                providedTitle = Convert.ToString(payload["name"]).Trim();

            string projetoJsonPath = Path.Combine(targetFolderFull, "projeto.json");
            bool createdEntry = false;
            string savedModelFile = "";
            string savedId = folder;

            lock (_catalogLock)
            {
                Dictionary<string, object> projMeta = null;
                if (File.Exists(projetoJsonPath))
                {
                    try
                    {
                        var existingText = File.ReadAllText(projetoJsonPath, Encoding.UTF8);
                        projMeta = serializer.DeserializeObject(existingText) as Dictionary<string, object>;
                    }
                    catch
                    {
                        projMeta = null;
                    }
                }
                else
                {
                    createdEntry = true;
                }

                if (projMeta == null)
                {
                    projMeta = new Dictionary<string, object>();
                }

                if (!projMeta.ContainsKey("id") || projMeta["id"] == null || string.IsNullOrWhiteSpace(Convert.ToString(projMeta["id"])))
                {
                    projMeta["id"] = !string.IsNullOrWhiteSpace(idParam) ? idParam : folder;
                }
                savedId = Convert.ToString(projMeta["id"]).Trim();

                string existingArquivo = projMeta.ContainsKey("arquivo") && projMeta["arquivo"] != null
                    ? Convert.ToString(projMeta["arquivo"]).Trim()
                    : arquivoParam;
                if (string.IsNullOrWhiteSpace(existingArquivo) && !string.IsNullOrWhiteSpace(fileParam))
                {
                    existingArquivo = Path.GetFileName(fileParam.Replace('\\', '/'));
                }

                var modelFile = FindModelFileInFolder(targetFolderFull, existingArquivo);
                if (modelFile != null)
                {
                    projMeta["arquivo"] = modelFile.Name;
                    savedModelFile = "Projetos/" + folder + "/" + modelFile.Name;
                }
                else if (!string.IsNullOrWhiteSpace(existingArquivo))
                {
                    projMeta["arquivo"] = existingArquivo;
                    savedModelFile = "Projetos/" + folder + "/" + existingArquivo;
                }

                if (!projMeta.ContainsKey("titulo") || projMeta["titulo"] == null || string.IsNullOrWhiteSpace(Convert.ToString(projMeta["titulo"])))
                {
                    string fallbackName = !string.IsNullOrWhiteSpace(providedTitle)
                        ? providedTitle
                        : FormatDefaultDisplayName(modelFile != null ? modelFile.Name : folder);
                    projMeta["titulo"] = fallbackName;
                }

                if (fichaObj != null)
                {
                    projMeta["fichaTecnica"] = fichaObj;
                }

                projMeta["config"] = configObj;

                // 1. Save individual Projetos/<folder>/projeto.json in UTF-8 without BOM
                var projFormatted = FormatJsonValue(projMeta, 0) + "\r\n";
                AtomicWriteUtf8(projetoJsonPath, projFormatted);

                // 2. Regenerate & sync consolidated root models.json for static hosting compatibility
                var catalog = BuildProjectsCatalogObject();
                var catalogFormatted = FormatJsonValue(catalog, 0) + "\r\n";
                AtomicWriteUtf8(_modelsJsonPath, catalogFormatted);
            }

            var resp =
                "{\"ok\":true,\"id\":\"" + EscapeJson(savedId) +
                "\",\"folder\":\"" + EscapeJson(folder) +
                "\",\"file\":\"" + EscapeJson(savedModelFile) +
                "\",\"projetoJson\":\"Projetos/" + EscapeJson(folder) + "/projeto.json\"" +
                ",\"created\":" + (createdEntry ? "true" : "false") + "}";
            WriteJsonResponse(netStream, 200, "OK", resp);
        }
        catch (Exception ex)
        {
            var err = "{\"ok\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
            WriteJsonResponse(netStream, 500, "Internal Server Error", err);
        }
    }

    private static string FormatJsonValue(object value, int indent)
    {
        if (value == null) return "null";
        if (value is bool) return ((bool)value) ? "true" : "false";
        if (value is string) return "\"" + EscapeJson((string)value) + "\"";
        if (value is int || value is long || value is short || value is byte)
        {
            return Convert.ToString(value, CultureInfo.InvariantCulture);
        }
        if (value is float || value is double || value is decimal)
        {
            return Convert.ToDouble(value, CultureInfo.InvariantCulture).ToString("0.####", CultureInfo.InvariantCulture);
        }

        var dict = value as IDictionary<string, object>;
        if (dict != null)
        {
            if (dict.Count == 0) return "{}";
            var sb = new StringBuilder();
            sb.Append("{\r\n");
            string pad = new string(' ', (indent + 1) * 2);
            string closePad = new string(' ', indent * 2);
            int idx = 0;
            foreach (var kv in dict)
            {
                if (idx > 0) sb.Append(",\r\n");
                sb.Append(pad);
                sb.Append("\"");
                sb.Append(EscapeJson(kv.Key));
                sb.Append("\": ");
                sb.Append(FormatJsonValue(kv.Value, indent + 1));
                idx++;
            }
            sb.Append("\r\n");
            sb.Append(closePad);
            sb.Append("}");
            return sb.ToString();
        }

        var enumerable = value as IEnumerable;
        if (enumerable != null)
        {
            var items = new List<object>();
            foreach (var it in enumerable) items.Add(it);
            if (items.Count == 0) return "[]";

            var sb = new StringBuilder();
            sb.Append("[\r\n");
            string pad = new string(' ', (indent + 1) * 2);
            string closePad = new string(' ', indent * 2);
            for (int i = 0; i < items.Count; i++)
            {
                if (i > 0) sb.Append(",\r\n");
                sb.Append(pad);
                sb.Append(FormatJsonValue(items[i], indent + 1));
            }
            sb.Append("\r\n");
            sb.Append(closePad);
            sb.Append("]");
            return sb.ToString();
        }

        return "\"" + EscapeJson(Convert.ToString(value, CultureInfo.InvariantCulture)) + "\"";
    }

    private string BuildModelsJson()
    {
        lock (_catalogLock)
        {
            var catalog = BuildProjectsCatalogObject();
            return FormatJsonValue(catalog, 0);
        }
    }

    private static string EscapeJson(string s)
    {
        if (s == null) return "";
        var sb = new StringBuilder(s.Length);
        foreach (char c in s)
        {
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"':  sb.Append("\\\""); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.AppendFormat("\\u{0:X4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        return sb.ToString();
    }

    private static void WriteJsonResponse(NetworkStream stream, int code, string reason, string json)
    {
        var bytes = Utf8NoBom.GetBytes(json);
        WriteBytesResponse(stream, code, reason, "application/json; charset=utf-8", bytes, "Cache-Control: no-store\r\n", false);
    }

    private static void WriteTextResponse(NetworkStream stream, int code, string reason, string body, bool isHead)
    {
        var bytes = Utf8NoBom.GetBytes(body);
        WriteBytesResponse(stream, code, reason, "text/plain; charset=utf-8", bytes, "", isHead);
    }

    private static void WriteBytesResponse(NetworkStream stream, int code, string reason, string contentType, byte[] body, string extraHeaders, bool isHead)
    {
        var headers =
            "HTTP/1.1 " + code + " " + reason + "\r\n" +
            "Content-Type: " + contentType + "\r\n" +
            "Content-Length: " + body.Length + "\r\n" +
            extraHeaders +
            "Connection: close\r\n\r\n";

        var headerBytes = Encoding.ASCII.GetBytes(headers);
        stream.Write(headerBytes, 0, headerBytes.Length);
        if (!isHead && body.Length > 0)
        {
            stream.Write(body, 0, body.Length);
        }
        stream.Flush();
    }
}
'@

Add-Type -TypeDefinition $serverCode -Language CSharp -ReferencedAssemblies System.Web.Extensions

$server = New-Object LocalPortfolioServer($rootDir, $Port)
try {
    $server.Run()
} finally {
    $server.Stop()
}
