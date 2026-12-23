using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

internal static class MediaBridge
{
    private static GlobalSystemMediaTransportControlsSessionManager _manager;
    private static string _lastArtKey = string.Empty;
    private static string _lastArtHash = string.Empty;
    private static string _lastArtMime = "image/jpeg";
    private static byte[] _lastArtBytes = null;

    private static string EscapeJson(string input)
    {
        if (string.IsNullOrEmpty(input)) return string.Empty;
        var sb = new StringBuilder(input.Length + 8);
        for (int i = 0; i < input.Length; i++)
        {
            char c = input[i];
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c == '\r' || c == '\n' || c == '\t') sb.Append(' ');
            else if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else sb.Append(c);
        }
        return sb.ToString();
    }

    private static string AttachId(string json, string reqId)
    {
        if (string.IsNullOrEmpty(reqId) || string.IsNullOrEmpty(json) || json[0] != '{')
            return json;
        return "{\"id\":" + reqId + "," + json.Substring(1);
    }

    private static string ShortSha256(byte[] data)
    {
        using (var sha = SHA256.Create())
        {
            byte[] hash = sha.ComputeHash(data);
            var sb = new StringBuilder(16);
            for (int i = 0; i < 8; i++)
                sb.Append(hash[i].ToString("x2", CultureInfo.InvariantCulture));
            return sb.ToString();
        }
    }

    private static T WaitResult<T>(IAsyncOperation<T> op, int timeoutMs)
    {
        Task<T> task = op.AsTask();
        if (!task.Wait(timeoutMs)) return default(T);
        return task.Result;
    }

    private static bool WaitBool(IAsyncOperation<bool> op, int timeoutMs)
    {
        Task<bool> task = op.AsTask();
        if (!task.Wait(timeoutMs)) return false;
        return task.Result;
    }

    private static GlobalSystemMediaTransportControlsSession GetSession()
    {
        if (_manager == null)
        {
            try
            {
                _manager = WaitResult(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 3000);
            }
            catch
            {
                _manager = null;
                return null;
            }
        }
        if (_manager == null) return null;

        GlobalSystemMediaTransportControlsSession session = _manager.GetCurrentSession();
        if (session != null) return session;

        var sessions = _manager.GetSessions();
        if (sessions != null && sessions.Count > 0) return sessions[0];
        return null;
    }

    private static void RefreshArtwork(GlobalSystemMediaTransportControlsSessionMediaProperties props, string artKey)
    {
        if (artKey == _lastArtKey && _lastArtBytes != null)
        {
            return;
        }
        _lastArtKey = artKey;
        _lastArtHash = string.Empty;
        _lastArtMime = "image/jpeg";
        _lastArtBytes = null;

        if (props == null || props.Thumbnail == null) return;

        IRandomAccessStreamWithContentType stream = null;
        DataReader reader = null;
        try
        {
            stream = WaitResult(props.Thumbnail.OpenReadAsync(), 2500);
            if (stream == null || stream.Size == 0 || stream.Size > 1500000) return;

            uint size = (uint)stream.Size;
            reader = new DataReader(stream.GetInputStreamAt(0));
            uint loaded = WaitResult(reader.LoadAsync(size), 2500);
            if (loaded == 0) return;

            byte[] bytes = new byte[loaded];
            reader.ReadBytes(bytes);

            _lastArtMime = string.IsNullOrEmpty(stream.ContentType) ? "image/jpeg" : stream.ContentType;
            _lastArtBytes = bytes;
            _lastArtHash = ShortSha256(bytes);
        }
        catch
        {
            _lastArtHash = string.Empty;
            _lastArtBytes = null;
        }
        finally
        {
            if (reader != null) reader.Dispose();
            if (stream != null) stream.Dispose();
        }
    }

    private static string EmptySnapshotJson()
    {
        return "{\"ok\":true,\"hasSession\":false,\"status\":\"stopped\",\"title\":\"\",\"artist\":\"\",\"album\":\"\",\"app\":\"\",\"positionSec\":0,\"durationSec\":0,\"artworkHash\":\"\",\"artworkMime\":\"\",\"canPlayPause\":true,\"canNext\":true,\"canPrevious\":true}";
    }

    private static string GetSnapshotJson(bool includeArt)
    {
        try
        {
            var session = GetSession();
            if (session == null) return EmptySnapshotJson();

            var props = WaitResult(session.TryGetMediaPropertiesAsync(), 2500);
            var playback = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();

            string status = "stopped";
            bool canPlayPause = true;
            bool canNext = true;
            bool canPrevious = true;

            if (playback != null)
            {
                string raw = playback.PlaybackStatus.ToString().ToLowerInvariant();
                if (raw == "playing") status = "playing";
                else if (raw == "paused") status = "paused";

                var controls = playback.Controls;
                if (controls != null)
                {
                    canPlayPause = controls.IsPlayPauseToggleEnabled || controls.IsPlayEnabled || controls.IsPauseEnabled;
                    canNext = controls.IsNextEnabled;
                    canPrevious = controls.IsPreviousEnabled;
                }
            }

            string title = (props != null && props.Title != null) ? props.Title : string.Empty;
            string artist = (props != null && props.Artist != null) ? props.Artist : string.Empty;
            string album = (props != null && props.AlbumTitle != null) ? props.AlbumTitle : string.Empty;
            string app = (session.SourceAppUserModelId != null) ? session.SourceAppUserModelId : string.Empty;

            double pos = timeline != null ? Math.Round(timeline.Position.TotalSeconds, 1) : 0.0;
            double dur = timeline != null ? Math.Round(timeline.EndTime.TotalSeconds, 1) : 0.0;

            string artKey = app + "|" + title + "|" + artist + "|" + album;
            if (includeArt && props != null)
            {
                RefreshArtwork(props, artKey);
            }
            else if (artKey != _lastArtKey)
            {
                _lastArtHash = string.Empty;
                _lastArtBytes = null;
            }

            string artHash = (artKey == _lastArtKey) ? _lastArtHash : string.Empty;
            string artMime = (artKey == _lastArtKey && artHash.Length > 0) ? _lastArtMime : string.Empty;

            var sb = new StringBuilder(384);
            sb.Append("{\"ok\":true,\"hasSession\":true");
            sb.Append(",\"status\":\"").Append(status).Append('"');
            sb.Append(",\"title\":\"").Append(EscapeJson(title)).Append('"');
            sb.Append(",\"artist\":\"").Append(EscapeJson(artist)).Append('"');
            sb.Append(",\"album\":\"").Append(EscapeJson(album)).Append('"');
            sb.Append(",\"app\":\"").Append(EscapeJson(app)).Append('"');
            sb.Append(",\"positionSec\":").Append(pos.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"durationSec\":").Append(dur.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"artworkHash\":\"").Append(EscapeJson(artHash)).Append('"');
            sb.Append(",\"artworkMime\":\"").Append(EscapeJson(artMime)).Append('"');
            sb.Append(",\"canPlayPause\":").Append(canPlayPause ? "true" : "false");
            sb.Append(",\"canNext\":").Append(canNext ? "true" : "false");
            sb.Append(",\"canPrevious\":").Append(canPrevious ? "true" : "false");
            sb.Append('}');
            return sb.ToString();
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"hasSession\":false,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    private static string GetArtworkJson(string requestedHash)
    {
        if (_lastArtBytes == null || _lastArtBytes.Length == 0 || string.IsNullOrEmpty(_lastArtHash))
        {
            return "{\"ok\":false,\"error\":\"no_artwork\"}";
        }
        if (!string.IsNullOrEmpty(requestedHash) && !string.Equals(requestedHash, _lastArtHash, StringComparison.OrdinalIgnoreCase))
        {
            return "{\"ok\":false,\"error\":\"hash_mismatch\"}";
        }
        var sb = new StringBuilder((_lastArtBytes.Length * 4) / 3 + 128);
        sb.Append("{\"ok\":true,\"hash\":\"").Append(EscapeJson(_lastArtHash)).Append('"');
        sb.Append(",\"mime\":\"").Append(EscapeJson(_lastArtMime)).Append('"');
        sb.Append(",\"data\":\"").Append(Convert.ToBase64String(_lastArtBytes)).Append("\"}");
        return sb.ToString();
    }

    private static string ExecuteCommand(string cmd, string arg)
    {
        if (cmd == "getart") return GetArtworkJson(arg);

        var session = GetSession();
        if (session == null) return "{\"ok\":false,\"fallback\":true,\"error\":\"no_session\"}";

        try
        {
            bool done = false;
            if (cmd == "play") done = WaitBool(session.TryPlayAsync(), 2500);
            else if (cmd == "pause") done = WaitBool(session.TryPauseAsync(), 2500);
            else if (cmd == "toggle") done = WaitBool(session.TryTogglePlayPauseAsync(), 2500);
            else if (cmd == "next") done = WaitBool(session.TrySkipNextAsync(), 2500);
            else if (cmd == "previous" || cmd == "prev") done = WaitBool(session.TrySkipPreviousAsync(), 2500);
            else if (cmd == "stop") done = WaitBool(session.TryStopAsync(), 2500);
            else if (cmd == "seek")
            {
                double sec;
                if (!double.TryParse(arg, NumberStyles.Float, CultureInfo.InvariantCulture, out sec))
                {
                    return "{\"ok\":false,\"fallback\":false,\"error\":\"bad_seek\"}";
                }
                long ticks = (long)(Math.Max(0.0, sec) * 10000000.0);
                done = WaitBool(session.TryChangePlaybackPositionAsync(ticks), 2500);
            }
            else
            {
                return "{\"ok\":false,\"error\":\"unknown_cmd\"}";
            }
            return "{\"ok\":" + (done ? "true" : "false") + ",\"fallback\":" + (done ? "false" : "true") + "}";
        }
        catch (Exception ex)
        {
            return "{\"ok\":false,\"fallback\":true,\"error\":\"" + EscapeJson(ex.Message) + "\"}";
        }
    }

    [STAThread]
    private static int Main()
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = new UTF8Encoding(false);

        try
        {
            _manager = WaitResult(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 3000);
        }
        catch
        {
            _manager = null;
        }

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            string trimmed = line.Trim();
            if (trimmed.Length == 0) continue;
            if (trimmed.Equals("exit", StringComparison.OrdinalIgnoreCase)) break;

            string reqId = string.Empty;
            string[] parts = trimmed.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int idx = 0;
            long parsedId;
            if (parts.Length >= 2 && long.TryParse(parts[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsedId))
            {
                reqId = parsedId.ToString(CultureInfo.InvariantCulture);
                idx = 1;
            }

            string verb = parts[idx].ToLowerInvariant();
            string arg = parts.Length > idx + 1 ? parts[idx + 1] : string.Empty;

            string output;
            if (verb == "status") output = GetSnapshotJson(true);
            else if (verb == "quick") output = GetSnapshotJson(false);
            else output = ExecuteCommand(verb, arg);

            Console.Out.WriteLine(AttachId(output, reqId));
            Console.Out.Flush();
        }
        return 0;
    }
}
