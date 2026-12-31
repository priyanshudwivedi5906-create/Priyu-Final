import { useEffect, useState } from "react";
import {
  CloudSun,
  Compass,
  Droplets,
  ExternalLink,
  Loader2,
  MapPin,
  Play,
  Radar,
  RefreshCw,
  Search,
  Square,
  Volume2,
  Wind,
  Youtube,
} from "lucide-react";
import { extractYouTubeVideoId } from "./FloatingYouTubePlayer";
import { api } from "../services/api";
import type {
  MapPlaceResult,
  SearchHistoryEntry,
  WeatherReport,
  YouTubeVideoItem,
} from "../types/priyu";

interface SearchViewProps {
  searchHistory: SearchHistoryEntry[];
  onRecordSearch: (entry: SearchHistoryEntry) => void;
  onReadAloud: (text: string) => void;
  onStopReading: () => void;
  isReading: boolean;
  onLocationContextChange: (label: string | null) => void;
  defaultLocation?: string;
  timezone?: string;
  onSetDefaultLocation?: (loc: string) => void;
  onPlayYouTube?: (video: { videoId: string; title: string; channelTitle?: string }) => void;
  initialSubTab?: SearchSubTab;
  youtubeSeed?: {
    query: string;
    configured: boolean;
    videos: YouTubeVideoItem[];
    youtubeSearchUrl: string;
    error?: string;
    seq: number;
  } | null;
  weatherSeed?: { report: WeatherReport; seq: number } | null;
}

export type SearchSubTab = "web" | "weather" | "youtube" | "maps" | "track";

export function SearchView({
  searchHistory,
  onRecordSearch,
  onReadAloud,
  onStopReading,
  isReading,
  onLocationContextChange,
  defaultLocation = "",
  timezone = "Asia/Kolkata",
  onSetDefaultLocation,
  onPlayYouTube,
  initialSubTab = "web",
  youtubeSeed,
  weatherSeed,
}: SearchViewProps) {
  const [subTab, setSubTab] = useState<SearchSubTab>(initialSubTab);

  // Web search state
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"standard" | "price_compare" | "verify" | "hindi_explain">("standard");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchHistoryEntry | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Real Open-Meteo Weather state
  const [weatherCity, setWeatherCity] = useState(defaultLocation);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherReport, setWeatherReport] = useState<WeatherReport | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  // Real YouTube search & direct-link playback state
  const [ytQuery, setYtQuery] = useState("");
  const [ytLoading, setYtLoading] = useState(false);
  const [ytResult, setYtResult] = useState<{
    configured: boolean;
    query: string;
    videos: YouTubeVideoItem[];
    youtubeSearchUrl: string;
    error?: string;
    retrievedAt: string;
  } | null>(null);
  const [ytDirectInput, setYtDirectInput] = useState("");
  const [ytDirectError, setYtDirectError] = useState<string | null>(null);

  // Maps & Location state
  const [mapQuery, setMapQuery] = useState("");
  const [manualLocation, setManualLocation] = useState(defaultLocation);
  const [coords, setCoords] = useState<{ lat: number; lng: number; precision: string } | null>(null);
  const [locError, setLocError] = useState<string | null>(null);
  const [mapSearching, setMapSearching] = useState(false);
  const [mapResult, setMapResult] = useState<{
    answer: string;
    places: MapPlaceResult[];
    googleMapsUrl: string;
    retrievedAt: string;
  } | null>(null);

  // Tracking state
  const [trackCategory, setTrackCategory] = useState<
    "weather" | "flight" | "train" | "market" | "sports" | "parcel"
  >("weather");
  const [trackId, setTrackId] = useState("");
  const [tracking, setTracking] = useState(false);
  const [trackResult, setTrackResult] = useState<{
    category: string;
    identifier: string;
    statusText: string;
    sources: Array<{ url: string; title: string }>;
    retrievedAt: string;
    disclaimer: string;
  } | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);

  // Sync voice-initiated tab switches and tool results
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (youtubeSeed) {
      setYtQuery(youtubeSeed.query);
      setYtResult({
        configured: youtubeSeed.configured,
        query: youtubeSeed.query,
        videos: youtubeSeed.videos,
        youtubeSearchUrl: youtubeSeed.youtubeSearchUrl,
        error: youtubeSeed.error,
        retrievedAt: new Date().toISOString(),
      });
      setSubTab("youtube");
    }
  }, [youtubeSeed?.seq]);

  useEffect(() => {
    if (weatherSeed) {
      setWeatherCity(weatherSeed.report.location);
      setWeatherReport(weatherSeed.report);
      setWeatherError(null);
      setSubTab("weather");
    }
  }, [weatherSeed?.seq]);

  const runWeather = async (overrideCity?: string) => {
    const city = (overrideCity ?? weatherCity).trim();
    if (!city) return;
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const report = await api.getWeather(city, timezone);
      setWeatherReport(report);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : "Could not fetch live weather.");
    } finally {
      setWeatherLoading(false);
    }
  };

  const runYouTubeSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? ytQuery).trim();
    if (!q) return;
    setYtLoading(true);
    setYtDirectError(null);
    try {
      const res = await api.searchYouTube(q);
      setYtResult(res);
    } catch (err) {
      setYtResult({
        configured: false,
        query: q,
        videos: [],
        youtubeSearchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        error: err instanceof Error ? err.message : "YouTube search failed.",
        retrievedAt: new Date().toISOString(),
      });
    } finally {
      setYtLoading(false);
    }
  };

  const handlePlayDirectYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractYouTubeVideoId(ytDirectInput);
    if (!id) {
      setYtDirectError("Enter a valid YouTube URL (youtube.com/watch?v=..., youtu.be/...) or 11-character video ID.");
      return;
    }
    setYtDirectError(null);
    onPlayYouTube?.({ videoId: id, title: `YouTube Video (${id})` });
    setYtDirectInput("");
  };

  const runSearch = async (overrideQuery?: string, overrideMode?: typeof mode) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) return;
    const m = overrideMode ?? mode;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await api.search(q, m);
      const entry: SearchHistoryEntry = {
        id: crypto.randomUUID(),
        query: res.query,
        mode: res.mode,
        answer: res.answer,
        sources: res.sources,
        googleSearchUrl: res.googleSearchUrl,
        retrievedAt: res.retrievedAt,
      };
      setSearchResult(entry);
      onRecordSearch(entry);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Live search failed.");
    } finally {
      setSearching(false);
    }
  };

  const requestLocation = () => {
    setLocError(null);
    if (!navigator.geolocation) {
      setLocError("Browser geolocation is unavailable. Enter a city or address manually.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const precision = pos.coords.accuracy < 150 ? "Precise" : "Approximate";
        setCoords({ lat, lng, precision });
        onLocationContextChange(`${lat}, ${lng} (${precision})`);
      },
      (err) => {
        setLocError(`Location permission not granted (${err.message}). You can supply a location manually.`);
      },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  };

  const runMapSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mapQuery.trim();
    if (!q) return;
    setMapSearching(true);
    setLocError(null);
    try {
      const res = await api.mapsSearch({
        query: q,
        latitude: coords?.lat,
        longitude: coords?.lng,
        locationLabel: manualLocation.trim() || undefined,
      });
      setMapResult({
        answer: res.answer,
        places: res.places,
        googleMapsUrl: res.googleMapsUrl,
        retrievedAt: res.retrievedAt,
      });
    } catch (err) {
      setLocError(err instanceof Error ? err.message : "Maps lookup failed.");
    } finally {
      setMapSearching(false);
    }
  };

  const runTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = trackId.trim();
    if (!id) return;
    setTracking(true);
    setTrackError(null);
    try {
      const res = await api.track(trackCategory, id);
      setTrackResult(res);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : "Tracking lookup failed.");
    } finally {
      setTracking(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--priyu-border)] pb-5">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            Live Search, Maps &amp; Tracking
          </h1>
          <p className="mt-1 text-sm text-[var(--priyu-text-muted)]">
            Grounded strictly in live Google Search and Google Maps responses — zero simulated links or prices.
          </p>
        </div>
        <a
          href={
            query.trim()
              ? `https://www.google.com/search?q=${encodeURIComponent(query.trim())}`
              : "https://www.google.com/"
          }
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3.5 py-2 text-xs font-medium hover:border-[var(--priyu-accent)] whitespace-nowrap"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Open Google.com
        </a>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--priyu-surface-muted)] p-1 w-fit">
        {(
          [
            { id: "web", label: "Web & Prices", Icon: Search },
            { id: "weather", label: "Weather", Icon: CloudSun },
            { id: "youtube", label: "YouTube", Icon: Youtube },
            { id: "maps", label: "Location & Maps", Icon: MapPin },
            { id: "track", label: "Public Tracking", Icon: Radar },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
              subTab === id
                ? "bg-[var(--priyu-surface)] text-[var(--priyu-text)] shadow-sm"
                : "text-[var(--priyu-text-muted)] hover:text-[var(--priyu-text)]"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* LIVE WEATHER (OPEN-METEO) */}
      {subTab === "weather" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runWeather();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={weatherCity}
              onChange={(e) => setWeatherCity(e.target.value)}
              placeholder="Enter city (e.g. Patna, Kolkata, Delhi, Mumbai)..."
              aria-label="Weather city"
              className="h-11 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3.5 text-sm focus:border-[var(--priyu-accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={weatherLoading || !weatherCity.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--priyu-accent)] px-5 text-sm font-semibold text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {weatherLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudSun className="h-4 w-4" />}
              Get Live Weather
            </button>
          </form>

          {weatherError && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
              {weatherError}
            </div>
          )}

          {weatherReport && (
            <article className="space-y-5 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--priyu-border)] pb-4">
                <div>
                  <h2 className="text-xl font-bold tracking-tight">
                    {weatherReport.location}
                    {weatherReport.country ? `, ${weatherReport.country}` : ""}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--priyu-text-muted)]">
                    {weatherReport.source} · {weatherReport.timezone} · Retrieved{" "}
                    <span className="font-mono">{new Date(weatherReport.retrievedAt).toLocaleString()}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onSetDefaultLocation && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultLocation(weatherReport.location)}
                      className="rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                    >
                      Set as Default City
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => runWeather(weatherReport.location)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onReadAloud(
                        `${weatherReport.location} mein abhi ${weatherReport.current.temperatureC} degree Celsius hai, ${weatherReport.current.condition}. Humidity ${weatherReport.current.humidity} percent aur wind ${weatherReport.current.windKmh} kilometer per hour hai.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Read aloud
                  </button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
                  <div className="text-xs text-[var(--priyu-text-muted)]">Current Temp</div>
                  <div className="mt-1 font-mono text-3xl font-bold text-[var(--priyu-accent)]">
                    {weatherReport.current.temperatureC}°C
                  </div>
                  <div className="mt-1 text-xs">{weatherReport.current.condition}</div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
                  <div className="text-xs text-[var(--priyu-text-muted)]">Feels Like / Rain</div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {weatherReport.current.feelsLikeC}°C
                  </div>
                  <div className="mt-1 text-xs text-[var(--priyu-text-muted)]">
                    Today rain chance: {weatherReport.today?.rainProbability ?? 0}%
                  </div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--priyu-text-muted)]">
                    <Droplets className="h-3.5 w-3.5" /> Humidity
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {weatherReport.current.humidity}%
                  </div>
                  <div className="mt-1 text-xs text-[var(--priyu-text-muted)]">
                    Precipitation: {weatherReport.current.precipitationMm} mm
                  </div>
                </div>
                <div className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-4">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--priyu-text-muted)]">
                    <Wind className="h-3.5 w-3.5" /> Wind Speed
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold">
                    {weatherReport.current.windKmh} km/h
                  </div>
                  {weatherReport.today?.sunrise && weatherReport.today?.sunset && (
                    <div className="mt-1 text-[11px] text-[var(--priyu-text-muted)]">
                      Rise {weatherReport.today.sunrise.split("T")[1]} · Set {weatherReport.today.sunset.split("T")[1]}
                    </div>
                  )}
                </div>
              </div>

              {weatherReport.daily.length > 0 && (
                <div className="space-y-2 border-t border-[var(--priyu-border)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--priyu-text-muted)]">5-Day Forecast</h3>
                  <div className="grid gap-2 sm:grid-cols-5">
                    {weatherReport.daily.map((day) => (
                      <div
                        key={day.date}
                        className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 text-xs"
                      >
                        <div className="font-mono font-semibold">{day.date}</div>
                        <div className="mt-1 text-[var(--priyu-text-muted)]">{day.condition}</div>
                        <div className="mt-2 font-mono">
                          {day.tempMaxC}° / <span className="text-[var(--priyu-text-muted)]">{day.tempMinC}°</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--priyu-text-muted)]">
                          Rain {day.rainProbability}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          )}
        </div>
      )}

      {/* YOUTUBE SEARCH & FLOATING PLAYER */}
      {subTab === "youtube" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runYouTubeSearch();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={ytQuery}
              onChange={(e) => setYtQuery(e.target.value)}
              placeholder="Search YouTube videos (requires YOUTUBE_API_KEY in Secrets)..."
              aria-label="YouTube search query"
              className="h-11 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3.5 text-sm focus:border-[var(--priyu-accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={ytLoading || !ytQuery.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--priyu-accent)] px-5 text-sm font-semibold text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {ytLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Youtube className="h-4 w-4" />}
              Search YouTube
            </button>
          </form>

          {/* Direct paste-URL / video ID quick-play (works with zero API key!) */}
          <form
            onSubmit={handlePlayDirectYouTube}
            className="flex flex-col gap-2 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-4 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={ytDirectInput}
              onChange={(e) => setYtDirectInput(e.target.value)}
              placeholder="Paste any YouTube URL or 11-char video ID to open in floating player..."
              aria-label="YouTube URL or video ID"
              className="h-10 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] px-3 text-xs focus:border-[var(--priyu-accent)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!ytDirectInput.trim()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-4 text-xs font-semibold hover:border-[var(--priyu-accent)] disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5" />
              Play in Popup
            </button>
          </form>

          {ytDirectError && (
            <div role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300">
              {ytDirectError}
            </div>
          )}

          {ytResult && (
            <div className="space-y-4">
              {ytResult.error && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
                  <span>{ytResult.error}</span>
                  <a
                    href={ytResult.youtubeSearchUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/50 px-3 py-1.5 font-medium text-amber-300 hover:bg-amber-400/10 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open on YouTube
                  </a>
                </div>
              )}

              {ytResult.videos.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {ytResult.videos.map((v) => (
                    <article
                      key={v.videoId}
                      className="flex flex-col overflow-hidden rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)]"
                    >
                      {v.thumbnailUrl && (
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          loading="lazy"
                          className="aspect-video w-full object-cover bg-black"
                        />
                      )}
                      <div className="flex flex-1 flex-col gap-2 p-3 text-xs">
                        <h3 className="line-clamp-2 font-semibold text-[var(--priyu-text)]">{v.title}</h3>
                        <p className="text-[var(--priyu-text-muted)]">{v.channelTitle}</p>
                        <div className="mt-auto flex items-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() =>
                              onPlayYouTube?.({
                                videoId: v.videoId,
                                title: v.title,
                                channelTitle: v.channelTitle,
                              })
                            }
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--priyu-accent)] px-3 py-1.5 font-semibold text-slate-950 cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Play in Popup
                          </button>
                          <a
                            href={v.watchUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Open ${v.title} on YouTube`}
                            className="inline-flex items-center justify-center rounded-md border border-[var(--priyu-border)] p-1.5 hover:border-[var(--priyu-accent)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* WEB & PRICE SEARCH */}
      {subTab === "web" && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
            className="space-y-3"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search live news, specs, prices (e.g. iPhone 16 Pro India price)..."
                aria-label="Search query"
                className="h-11 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3.5 text-sm focus:border-[var(--priyu-accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={searching || !query.trim()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--priyu-accent)] px-5 text-sm font-semibold text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                Search
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["standard", "Standard"],
                  ["price_compare", "Compare Prices"],
                  ["verify", "Verify Sources"],
                  ["hindi_explain", "Explain in Hindi"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                    mode === m
                      ? "bg-[var(--priyu-accent-soft)] text-[var(--priyu-accent)] border border-[var(--priyu-accent)]/40"
                      : "border border-[var(--priyu-border)] text-[var(--priyu-text-muted)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </form>

          {searchError && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
              {searchError}
            </div>
          )}

          {searchResult && (
            <article className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--priyu-border)] pb-3">
                <div>
                  <h2 className="font-semibold">{searchResult.query}</h2>
                  <p className="text-xs text-[var(--priyu-text-muted)]">
                    Retrieved <span className="font-mono">{new Date(searchResult.retrievedAt).toLocaleString()}</span>
                    <span aria-hidden="true"> · </span>
                    {searchResult.sources.length} citations
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isReading ? (
                    <button
                      type="button"
                      onClick={onStopReading}
                      className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Stop reading
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onReadAloud(searchResult.answer)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      Read aloud
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => runSearch(searchResult.query, searchResult.mode)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh
                  </button>
                  <a
                    href={searchResult.googleSearchUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium text-[var(--priyu-accent)] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Open in Google
                  </a>
                </div>
              </div>

              <div className="whitespace-pre-wrap text-sm leading-relaxed">{searchResult.answer}</div>

              {searchResult.sources.length > 0 && (
                <div className="space-y-2 border-t border-[var(--priyu-border)] pt-3">
                  <h3 className="text-xs font-semibold text-[var(--priyu-text-muted)]">Returned Sources</h3>
                  <ul className="space-y-1.5">
                    {searchResult.sources.map((src) => (
                      <li key={src.url}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--priyu-accent)] hover:underline"
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span>{src.title}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>
          )}

          {searchHistory.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--priyu-text-muted)]">Recent Searches</h3>
              <div className="flex flex-wrap gap-2">
                {searchHistory.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setQuery(item.query);
                      setMode(item.mode);
                      setSearchResult(item);
                    }}
                    className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 py-1.5 text-xs hover:border-[var(--priyu-accent)] cursor-pointer"
                  >
                    {item.query}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* LOCATION & MAPS */}
      {subTab === "maps" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-4">
            <div className="text-sm">
              {coords ? (
                <span>
                  Location active:{" "}
                  <span className="font-mono">
                    {coords.lat}, {coords.lng}
                  </span>{" "}
                  ({coords.precision})
                </span>
              ) : (
                <span className="text-[var(--priyu-text-muted)]">
                  No browser coordinates shared. Grant permission or enter a city manually.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={requestLocation}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--priyu-accent)] cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5" />
                Use My Location
              </button>
              <a
                href="https://www.google.com/maps"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--priyu-border)] px-3 py-1.5 text-xs font-medium text-[var(--priyu-accent)] hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Google Maps
              </a>
            </div>
          </div>

          <form onSubmit={runMapSearch} className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={mapQuery}
              onChange={(e) => setMapQuery(e.target.value)}
              placeholder="e.g. nearest hospital, cafes, Kolkata route"
              className="h-11 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 text-sm sm:col-span-2"
            />
            <input
              type="text"
              value={manualLocation}
              onChange={(e) => setManualLocation(e.target.value)}
              placeholder="Manual city (optional)"
              className="h-11 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 text-sm"
            />
            <button
              type="submit"
              disabled={mapSearching || !mapQuery.trim()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[var(--priyu-accent)] px-4 text-xs font-semibold text-slate-950 disabled:opacity-50 cursor-pointer sm:w-fit"
            >
              {mapSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
              Search Places
            </button>
          </form>

          {locError && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-300">
              {locError}
            </div>
          )}

          {mapResult && (
            <div className="space-y-4 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--priyu-border)] pb-3">
                <p className="text-xs text-[var(--priyu-text-muted)]">
                  Retrieved <span className="font-mono">{new Date(mapResult.retrievedAt).toLocaleString()}</span>
                </p>
                <a
                  href={mapResult.googleMapsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--priyu-accent)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Navigate in Google Maps
                </a>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{mapResult.answer}</p>
              {mapResult.places.length > 0 && (
                <div className="grid gap-3 pt-2 sm:grid-cols-2">
                  {mapResult.places.map((p) => (
                    <a
                      key={p.url}
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-bg)] p-3 hover:border-[var(--priyu-accent)]"
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold text-sm">
                        <span>{p.name}</span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--priyu-accent)]" />
                      </div>
                      {p.reviewSnippets.length > 0 && (
                        <p className="mt-1.5 text-xs text-[var(--priyu-text-muted)]">
                          {p.reviewSnippets[0]}
                        </p>
                      )}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* PUBLIC TRACKING */}
      {subTab === "track" && (
        <div className="space-y-5">
          <form onSubmit={runTrack} className="flex flex-col gap-3 sm:flex-row">
            <select
              value={trackCategory}
              onChange={(e) => setTrackCategory(e.target.value as any)}
              aria-label="Tracking category"
              className="h-11 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3 text-sm"
            >
              <option value="weather">Weather</option>
              <option value="flight">Flight status</option>
              <option value="train">Train status</option>
              <option value="market">Market quote</option>
              <option value="sports">Sports score</option>
              <option value="parcel">Parcel carrier lookup</option>
            </select>
            <input
              type="text"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder={
                trackCategory === "weather"
                  ? "City (e.g. Kolkata, Delhi)"
                  : trackCategory === "flight"
                    ? "Flight number (e.g. AI 202)"
                    : trackCategory === "train"
                      ? "Train number (e.g. 12301)"
                      : trackCategory === "market"
                        ? "Symbol (e.g. NIFTY 50, AAPL)"
                        : trackCategory === "sports"
                          ? "Match or team name"
                          : "Tracking number / carrier name"
              }
              className="h-11 flex-1 rounded-md border border-[var(--priyu-border)] bg-[var(--priyu-surface)] px-3.5 text-sm"
            />
            <button
              type="submit"
              disabled={tracking || !trackId.trim()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-[var(--priyu-accent)] px-5 text-sm font-semibold text-slate-950 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {tracking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
              Check Status
            </button>
          </form>

          {trackError && (
            <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
              {trackError}
            </div>
          )}

          {trackResult && (
            <div className="space-y-3 rounded-lg border border-[var(--priyu-border)] bg-[var(--priyu-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--priyu-border)] pb-3">
                <h2 className="font-semibold">
                  {trackResult.category.toUpperCase()} · {trackResult.identifier}
                </h2>
                <span className="font-mono text-xs text-[var(--priyu-text-muted)]">
                  {new Date(trackResult.retrievedAt).toLocaleString()}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{trackResult.statusText}</p>
              <p className="text-xs text-[var(--priyu-text-muted)]">{trackResult.disclaimer}</p>
              {trackResult.sources.length > 0 && (
                <div className="flex flex-wrap gap-3 pt-2">
                  {trackResult.sources.map((s) => (
                    <a
                      key={s.url}
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--priyu-accent)] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {s.title}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
