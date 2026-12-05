import { Icon } from "@getpaseo/plugin/client/react-native";
import { ExternalLink } from "@getpaseo/plugin/client/ui";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Image as RNImage, Pressable, StyleSheet, Text, View } from "react-native";
import { fitView, project, tileZoom, toScreen, visibleTiles, zoomAround } from "../../shared/logic/mapMath";
import { hotspotPoints, imageRef } from "../../shared/logic/references-model";
import { asRecord, finiteNumber, list, optionalText, text, type Props } from "../../shared/logic/values";
import { useGeocodePlace, useImageSearch, useMapTileLoader } from "../loaders";
import { ErrorLine } from "../node-renderer";
import { useUiRuntime, type ImageUrl } from "../runtime";
import { LoadedImageView } from "./content";
import { ImageLightbox } from "./image-lightbox";

export function ImageSearch({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const query = text(props.query);
  const alt = optionalText(props.alt) ?? query;
  const aspect = optionalText(props.aspect) ?? "wide";
  const found = useImageSearch(query);
  const height = aspect === "tall" ? 260 : aspect === "square" ? 220 : 180;

  if (!query.trim()) return <ErrorLine message="ImageSearch query is empty" />;
  if (found === null) {
    return (
      <View
        style={{
          height,
          borderRadius: 8,
          backgroundColor: theme.colors.surface2,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>
          Searching photo for “{query}”…
        </Text>
      </View>
    );
  }
  if (!found.ok) {
    return (
      <View
        style={{
          borderRadius: 8,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface2,
          padding: 10,
        }}
      >
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{found.error}</Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 4 }}>
      <LoadedImageView src={found.image.url} alt={alt} height={height} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <ExternalLink href={found.image.sourceUrl}>
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
            {found.image.title}
          </Text>
        </ExternalLink>
        {found.image.creator || found.image.license ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
            · {[found.image.creator, found.image.license].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function GalleryLightbox({
  item,
  onClose,
}: {
  item: { src?: string; query?: string; caption: string | null };
  onClose(): void;
}) {
  const { loadImage } = useUiRuntime();
  const found = useImageSearch(item.query ?? "");
  const [loaded, setLoaded] = useState<ImageUrl | null>(null);

  useEffect(() => {
    if (item.query || !item.src || !loadImage) return;
    let live = true;
    void loadImage(item.src).then((res) => {
      if (live) setLoaded(res);
    });
    return () => {
      live = false;
    };
  }, [item.query, item.src, loadImage]);

  const result = item.query ? (found === null ? null : found.ok ? { ok: true as const, url: found.image.url } : found) : loaded;
  const failed = result !== null && !result.ok;
  // The tile already shows why the image failed, so a failed lookup just closes.
  useEffect(() => {
    if (failed) onClose();
  }, [failed, onClose]);

  if (result === null || !result.ok) return null;
  return <ImageLightbox uri={result.url} title={item.caption ?? item.query ?? item.src ?? "Image"} onClose={onClose} />;
}

export function Gallery({ props }: { props: Props }) {
  const { theme, compact } = useUiRuntime();
  const rawItems = list(props.images);
  const cols = compact ? 1 : Math.max(1, Math.min(4, finiteNumber(props.columns) ?? 2));
  const [selected, setSelected] = useState<{ src?: string; query?: string; caption: string | null } | null>(
    null,
  );

  const items = rawItems.map((item) => {
    if (typeof item === "string") return { src: item, query: undefined, caption: null };
    const rec = asRecord(item);
    if (rec) {
      return {
        src: optionalText(rec.src) ?? undefined,
        query: optionalText(rec.query) ?? undefined,
        caption: optionalText(rec.caption),
      };
    }
    return { src: undefined, query: undefined, caption: null };
  });

  const rows: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));

  return (
    <View style={{ gap: 8 }}>
      {rows.map((row, rIdx) => (
        <View key={rIdx} style={{ flexDirection: compact ? "column" : "row", gap: 8 }}>
          {row.map((item, cIdx) => (
            <Pressable
              key={cIdx}
              onPress={() => setSelected(item)}
              style={{
                flex: 1,
                borderRadius: 8,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface2,
                padding: 8,
                gap: 4,
              }}
            >
              {item.query ? (
                <ImageSearch props={{ query: item.query, alt: item.caption ?? item.query }} />
              ) : item.src ? (
                <LoadedImageView src={item.src} alt={item.caption} height={150} zoomable={false} />
              ) : null}
            </Pressable>
          ))}
        </View>
      ))}
      {selected ? <GalleryLightbox item={selected} onClose={() => setSelected(null)} /> : null}
    </View>
  );
}

interface PlaceSpec {
  name: string;
  lat: number | null;
  lng: number | null;
  note: string | null;
}

export function MapView({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const geocode = useGeocodePlace();
  const loadTile = useMapTileLoader();
  const route = props.route === true;

  const places: PlaceSpec[] = useMemo(
    () =>
      list(props.places).flatMap((item): PlaceSpec[] => {
        if (typeof item === "string") return [{ name: item, lat: null, lng: null, note: null }];
        const rec = asRecord(item);
        if (!rec) return [];
        const name = text(rec.name ?? rec.title);
        if (!name) return [];
        return [
          {
            name,
            lat: finiteNumber(rec.lat),
            lng: finiteNumber(rec.lng),
            note: optionalText(rec.note),
          },
        ];
      }),
    [props.places],
  );

  // Each found place keeps its index in the list, so pin 3 is the list's third place even when an
  // earlier one couldn't be found.
  const [resolved, setResolved] = useState<
    ReadonlyArray<{ index: number; name: string; lat: number; lng: number; note: string | null }>
  >([]);
  const [missing, setMissing] = useState<ReadonlyMap<number, string>>(new Map());

  useEffect(() => {
    let live = true;
    async function run() {
      const out: { index: number; name: string; lat: number; lng: number; note: string | null }[] = [];
      const notFound = new Map<number, string>();
      let near: { lat: number; lng: number } | null = null;
      for (const [index, place] of places.entries()) {
        if (place.lat !== null && place.lng !== null) {
          near = { lat: place.lat, lng: place.lng };
          out.push({ index, name: place.name, lat: place.lat, lng: place.lng, note: place.note });
        } else {
          const found = await geocode(place.name, near);
          if (!live) return;
          if (found.ok) {
            near = { lat: found.lat, lng: found.lng };
            out.push({ index, name: place.name, lat: found.lat, lng: found.lng, note: place.note });
          } else {
            notFound.set(index, found.error);
          }
        }
      }
      if (live) {
        setResolved(out);
        setMissing(notFound);
      }
    }
    void run();
    return () => {
      live = false;
    };
  }, [geocode, places]);

  // The map's width on screen: pins and tiles are placed for it, from a phone to a wide card.
  const [measured, setMeasured] = useState(0);
  const mapSize = useMemo(() => ({ width: measured > 0 ? measured : 520, height: 220 }), [measured]);
  const worldPoints = useMemo(() => resolved.map((p) => project(p.lat, p.lng)), [resolved]);
  const fitted = useMemo(() => fitView(worldPoints, mapSize, 36, 15), [worldPoints, mapSize]);
  const [zoomDelta, setZoomDelta] = useState(0);
  const view = useMemo(
    () => zoomAround(fitted, fitted.zoom + zoomDelta, { left: mapSize.width / 2, top: mapSize.height / 2 }, mapSize),
    [fitted, zoomDelta, mapSize],
  );
  const tiles = useMemo(() => visibleTiles(view, mapSize, tileZoom(view)), [view, mapSize]);
  const screen = resolved.map((place) => ({ place, pt: toScreen(project(place.lat, place.lng), view, mapSize) }));
  const [tileData, setTileData] = useState<ReadonlyMap<string, string>>(new Map());
  const [tileError, setTileError] = useState<string | null>(null);
  const loaded = useRef(tileData);
  loaded.current = tileData;

  // Fetch the tiles on screen once per layout. A tile arriving doesn't restart the others (that
  // threw away every result still in flight), and a failed one is tried twice more before the
  // map says why it is blank.
  useEffect(() => {
    let live = true;
    const wanted = tiles.filter((tile) => !loaded.current.has(`${tile.z}/${tile.x}/${tile.y}`));
    async function fetchTile(tile: (typeof tiles)[number]): Promise<void> {
      const k = `${tile.z}/${tile.x}/${tile.y}`;
      for (let attempt = 0; attempt < 3 && live; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
        const res = await loadTile(tile.z, tile.x, tile.y).catch((cause: unknown) => ({
          ok: false as const,
          error: cause instanceof Error ? cause.message : String(cause),
        }));
        if (!live) return;
        if (res.ok) {
          setTileData((prev) => new Map(prev).set(k, res.dataUrl));
          return;
        }
        // Web lookups turned off: trying again won't help.
        const off = "off" in res && res.off === true;
        if (off || attempt === 2) {
          setTileError(res.error);
          return;
        }
      }
    }
    // Two at a time, as the daemon fetches them.
    const queue = [...wanted];
    const worker = async () => {
      while (live && queue.length > 0) await fetchTile(queue.shift()!);
    };
    void Promise.all([worker(), worker()]);
    return () => {
      live = false;
    };
  }, [loadTile, tiles]);

  return (
    <View
      style={{
        borderRadius: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        overflow: "hidden",
        gap: 8,
      }}
    >
      {resolved.length > 0 ? (
        <View
          onLayout={(e) => setMeasured(Math.round(e.nativeEvent.layout.width))}
          style={{ width: "100%", height: mapSize.height, backgroundColor: theme.colors.surface1, overflow: "hidden" }}
        >
          {tiles.map((tile) => {
            const uri = tileData.get(`${tile.z}/${tile.x}/${tile.y}`);
            return uri ? (
              <RNImage
                key={tile.key}
                source={{ uri }}
                style={{
                  position: "absolute",
                  left: tile.left,
                  top: tile.top,
                  width: tile.size,
                  height: tile.size,
                }}
              />
            ) : null;
          })}
          {route
            ? screen.slice(1).map(({ pt: to }, idx) => {
                // A straight leg from the previous stop: a thin bar, rotated into place.
                const from = screen[idx]!.pt;
                const dx = to.left - from.left;
                const dy = to.top - from.top;
                const length = Math.hypot(dx, dy);
                return (
                  <View
                    key={`leg:${idx}`}
                    style={{
                      position: "absolute",
                      left: (from.left + to.left) / 2 - length / 2,
                      top: (from.top + to.top) / 2 - 1.5,
                      width: length,
                      height: 3,
                      borderRadius: 1.5,
                      backgroundColor: theme.colors.accent,
                      opacity: 0.7,
                      transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
                    }}
                  />
                );
              })
            : null}
          {screen.map(({ place, pt }) => {
            return (
              <View
                key={`${place.name}:${place.index}`}
                style={{
                  position: "absolute",
                  left: pt.left - 11,
                  top: pt.top - 11,
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  backgroundColor: theme.colors.accent,
                  borderWidth: 2,
                  borderColor: theme.colors.surface0,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: theme.colors.accentForeground, fontSize: 10, fontWeight: "700" }}>
                  {place.index + 1}
                </Text>
              </View>
            );
          })}
          <View style={{ position: "absolute", right: 8, top: 8, gap: 4 }}>
            <Pressable
              onPress={() => setZoomDelta((d) => d + 1)}
              style={{
                width: 26,
                height: 26,
                borderRadius: 6,
                backgroundColor: theme.colors.surface0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "700" }}>+</Text>
            </Pressable>
            <Pressable
              onPress={() => setZoomDelta((d) => d - 1)}
              style={{
                width: 26,
                height: 26,
                borderRadius: 6,
                backgroundColor: theme.colors.surface0,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: 14, fontWeight: "700" }}>−</Text>
            </Pressable>
          </View>
          {tileError !== null && tiles.some((tile) => !tileData.has(`${tile.z}/${tile.x}/${tile.y}`)) ? (
            <Text
              style={{
                position: "absolute",
                left: 8,
                bottom: 6,
                right: 44,
                color: theme.colors.foregroundMuted,
                fontSize: 11,
              }}
            >
              Some map tiles didn't load: {tileError}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={{ padding: 10, gap: 6 }}>
        {places.map((p, idx) => (
          <View key={`${p.name}:${idx}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View
              style={{
                width: 20,
                height: 20,
                borderRadius: 10,
                backgroundColor: theme.colors.accent,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ color: theme.colors.accentForeground, fontSize: 10.5, fontWeight: "700" }}>
                {idx + 1}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
                {p.name}
                {route && idx < places.length - 1 ? " →" : ""}
              </Text>
              {p.note ? (
                <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11.5 }}>{p.note}</Text>
              ) : null}
              {missing.has(idx) ? (
                <Text style={{ color: theme.colors.statusWarning, fontSize: 11.5 }}>Not on the map: {missing.get(idx)}</Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Hotspots({ props }: { props: Props }) {
  const { theme } = useUiRuntime();
  const img = imageRef(text(props.image));
  const { points, problems } = hotspotPoints(list(props.points));
  const [active, setActive] = useState<number>(points[0]?.number ?? 1);

  return (
    <View style={{ gap: 8 }}>
      {img.kind === "invalid" ? <ErrorLine message={img.error} /> : null}
      {img.kind === "load" ? (
        <LoadedImageView
          src={img.src}
          height={220}
          overlay={() =>
            points.map((pt) => {
              const isSelected = active === pt.number;
              const size = isSelected ? 24 : 20;
              return (
                <Pressable
                  key={pt.number}
                  accessibilityRole="button"
                  accessibilityLabel={`${pt.number}: ${pt.title}`}
                  onPress={() => setActive(pt.number)}
                  hitSlop={8}
                  style={{
                    position: "absolute",
                    left: `${pt.x}%`,
                    top: `${pt.y}%`,
                    width: size,
                    height: size,
                    marginLeft: -size / 2,
                    marginTop: -size / 2,
                    borderRadius: size / 2,
                    backgroundColor: isSelected ? theme.colors.accent : theme.colors.surface0,
                    borderWidth: 2,
                    borderColor: isSelected ? theme.colors.surface0 : theme.colors.accent,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      color: isSelected ? theme.colors.accentForeground : theme.colors.foreground,
                      fontSize: 11,
                      fontWeight: "700",
                    }}
                  >
                    {pt.number}
                  </Text>
                </Pressable>
              );
            })
          }
        />
      ) : null}
      <View style={{ gap: 6 }}>
        {points.map((pt) => {
          const isSelected = active === pt.number;
          return (
            <Pressable
              key={pt.number}
              onPress={() => setActive(pt.number)}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
                padding: 8,
                borderRadius: 8,
                borderWidth: isSelected ? 1.5 : StyleSheet.hairlineWidth,
                borderColor: isSelected ? theme.colors.foregroundMuted : theme.colors.border,
                backgroundColor: theme.colors.surface2,
              }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: isSelected ? theme.colors.accent : theme.colors.surface1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    color: isSelected ? theme.colors.accentForeground : theme.colors.foreground,
                    fontSize: 11,
                    fontWeight: "700",
                  }}
                >
                  {pt.number}
                </Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: theme.colors.foreground, fontSize: 12.5, fontWeight: "600" }}>
                  {pt.title}
                </Text>
                {pt.text ? (
                  <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}>{pt.text}</Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
        {problems.map((p, i) => (
          <ErrorLine key={i} message={p} />
        ))}
      </View>
    </View>
  );
}
