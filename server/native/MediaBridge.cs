using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

internal static class MediaBridge
{
    private static GlobalSystemMediaTransportControlsSessionManager _manager;
    private static string _lastArtKey = string.Empty;
    private static string _lastArtData = string.Empty;

    private static string EscapeJson(string input)
    {
        if (string.IsNullOrEmpty(input)) return string.Empty;
        var sb = new StringBuilder(input.Length + 8);
        for (int i = 0; i < input.Length; i++)
        {
            char c = input[i];
            if (c == '\\') sb.Append("\\\\");
            else if (c == '"') sb.Append("\\\"");
            else if (c == '\r') sb.Append(' ');
            else if (c == '\n') sb.Append(' ');
            else if (c == '\t') sb.Append(' ');
            else if (c < 0x20) sb.Append("\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture));
            else sb.Append(c);
        }
        return sb.ToString();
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

    private static string ReadArtworkDataUrl(GlobalSystemMediaTransportControlsSessionMediaProperties props, string artKey)
    {
        if (artKey == _lastArtKey && _lastArtData.Length > 0)
        {
            return _lastArtData;
        }
        _lastArtKey = artKey;
        _lastArtData = string.Empty;

        if (props == null || props.Thumbnail == null) return string.Empty;

        IRandomAccessStreamWithContentType stream = null;
        DataReader reader = null;
        try
        {
            stream = WaitResult(props.Thumbnail.OpenReadAsync(), 2500);
            if (stream == null || stream.Size == 0 || stream.Size > 1200000) return string.Empty;

            uint size = (uint)stream.Size;
            reader = new DataReader(stream.GetInputStreamAt(0));
            uint loaded = WaitResult(reader.LoadAsync(size), 2500);
            if (loaded == 0) return string.Empty;

            byte[] bytes = new byte[loaded];
            reader.ReadBytes(bytes);

            string mime = string.IsNullOrEmpty(stream.ContentType) ? "image/jpeg" : stream.ContentType;
            _lastArtData = "data:" + mime + ";base64," + Convert.ToBase64String(bytes);
            return _lastArtData;
        }
        catch
        {
            return string.Empty;
        }
        finally
        {
            if (reader != null) reader.Dispose();
            if (stream != null) stream.Dispose();
        }
    }

    private static string EmptySnapshotJson()
    {
        return "{\"ok\":true,\"hasSession\":false,\"status\":\"stopped\",\"title\":\"\",\"artist\":\"\",\"album\":\"\",\"app\":\"\",\"positionSec\":0,\"durationSec\":0,\"artwork\":\"\",\"canPlayPause\":true,\"canNext\":true,\"canPrevious\":true}";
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
            string artwork = string.Empty;
            if (includeArt && props != null)
            {
                artwork = ReadArtworkDataUrl(props, artKey);
            }
            else if (artKey == _lastArtKey)
            {
                artwork = _lastArtData;
            }

            var sb = new StringBuilder(artwork.Length + 384);
            sb.Append("{\"ok\":true,\"hasSession\":true");
            sb.Append(",\"status\":\"").Append(status).Append('"');
            sb.Append(",\"title\":\"").Append(EscapeJson(title)).Append('"');
            sb.Append(",\"artist\":\"").Append(EscapeJson(artist)).Append('"');
            sb.Append(",\"album\":\"").Append(EscapeJson(album)).Append('"');
            sb.Append(",\"app\":\"").Append(EscapeJson(app)).Append('"');
            sb.Append(",\"positionSec\":").Append(pos.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"durationSec\":").Append(dur.ToString(CultureInfo.InvariantCulture));
            sb.Append(",\"artwork\":\"").Append(EscapeJson(artwork)).Append('"');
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

    private static string ExecuteCommand(string cmd, string arg)
    {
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

            string[] parts = trimmed.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            string verb = parts[0].ToLowerInvariant();
            string arg = parts.Length >= 2 ? parts[1] : string.Empty;

            string output;
            if (verb == "status") output = GetSnapshotJson(true);
            else if (verb == "quick") output = GetSnapshotJson(false);
            else output = ExecuteCommand(verb, arg);

            Console.Out.WriteLine(output);
            Console.Out.Flush();
        }
        return 0;
    }
}
