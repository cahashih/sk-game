import { describe, expect, it } from 'vitest';
import { GEO_VIEWBOX, RUSSIA_MAP_DATA, WORLD_MAP_DATA } from '../src/config/geoMapData';
import { projectRussia, projectRussiaPct, projectWorld } from '../src/config/geoProjection';
import { getStadiumById, STADIUMS_CONFIG } from '../src/config/stadiums';

describe('Natural Earth vector map & WGS84 geography', () => {
  it('ships valid non-empty offline SVG path layers', () => {
    for (const [key, d] of Object.entries(RUSSIA_MAP_DATA)) {
      expect(d.length, `RUSSIA_MAP_DATA.${key}`).toBeGreaterThan(20);
      expect(d.startsWith('M'), `RUSSIA_MAP_DATA.${key} starts with M`).toBe(true);
    }
    for (const [key, d] of Object.entries(WORLD_MAP_DATA)) {
      expect(d.length, `WORLD_MAP_DATA.${key}`).toBeGreaterThan(20);
      expect(d.startsWith('M'), `WORLD_MAP_DATA.${key} starts with M`).toBe(true);
    }
  });

  it('projects all 34 stadiums inside the 1000x560 viewBox with valid WGS84 coordinates', () => {
    expect(STADIUMS_CONFIG.length).toBe(34);
    for (const s of STADIUMS_CONFIG) {
      expect(s.geo.lat).toBeGreaterThan(-60);
      expect(s.geo.lat).toBeLessThan(78);
      expect(s.geo.lon).toBeGreaterThanOrEqual(-180);
      expect(s.geo.lon).toBeLessThanOrEqual(180);

      const mode = s.region === 'world' ? 'world' : 'russia';
      const pt = mode === 'world' ? projectWorld(s.geo.lat, s.geo.lon) : projectRussia(s.geo.lat, s.geo.lon);
      expect(pt.x, `${s.id} x`).toBeGreaterThan(0);
      expect(pt.x, `${s.id} x`).toBeLessThan(GEO_VIEWBOX.width);
      expect(pt.y, `${s.id} y`).toBeGreaterThan(0);
      expect(pt.y, `${s.id} y`).toBeLessThan(GEO_VIEWBOX.height);

      if (mode === 'russia') {
        const pct = projectRussiaPct(s.geo.lat, s.geo.lon);
        expect(Math.abs(pct.x - s.mapCoords.x), `${s.id} mapCoords.x sync`).toBeLessThanOrEqual(0.2);
        expect(Math.abs(pct.y - s.mapCoords.y), `${s.id} mapCoords.y sync`).toBeLessThanOrEqual(0.2);
      }
    }
  });

  it('preserves real west-to-east and north-to-south ordering across Russia (Web Mercator)', () => {
    const px = (id: string) => {
      const s = getStadiumById(id);
      return projectRussia(s.geo.lat, s.geo.lon);
    };

    // West -> East across Russia
    const westToEast = [
      'spb_ingria',
      'moscow_krylatskoye',
      'kolomna_center',
      'nizhny_novgorod_trud',
      'kirov_dinamo',
      'perm_yunost',
      'yekaterinburg_yunost',
      'omsk_krasnaya_zvezda',
      'tomsk_trud',
      'divnogorsk_sputnik',
      'irkutsk_baikal',
      'chita_vysokogorye',
      'khabarovsk_yunost',
    ];
    for (let i = 1; i < westToEast.length; i += 1) {
      expect(
        px(westToEast[i]).x,
        `${westToEast[i]} should be east of ${westToEast[i - 1]}`
      ).toBeGreaterThan(px(westToEast[i - 1]).x);
    }

    // Specific user-visible regional relationships
    expect(px('cherepovets_stroitel').x).toBeLessThan(px('vologda_lokomotiv').x);
    expect(px('yaroslavl_slavneft').x).toBeLessThan(px('kostroma_urozhay').x);
    expect(px('vologda_lokomotiv').y).toBeLessThan(px('yaroslavl_slavneft').y);
    expect(px('murmansk_stroitel').y).toBeLessThan(px('olenegorsk_gornyak').y);
    expect(px('olenegorsk_gornyak').y).toBeLessThan(px('monchegorsk_sever').y);
    expect(px('monchegorsk_sever').y).toBeLessThan(px('arkhangelsk_trud').y);
    expect(px('arkhangelsk_trud').y).toBeLessThan(px('vologda_lokomotiv').y);
    expect(px('vologda_lokomotiv').y).toBeLessThan(px('moscow_krylatskoye').y);
    expect(px('moscow_krylatskoye').y).toBeLessThan(px('kolomna_center').y);
  });

  it('preserves real west-to-east ordering across World arenas', () => {
    const wx = (id: string) => {
      const s = getStadiumById(id);
      return projectWorld(s.geo.lat, s.geo.lon);
    };

    expect(wx('calgary_oval').x).toBeLessThan(wx('salt_lake_utah').x);
    expect(wx('salt_lake_utah').x).toBeLessThan(wx('heerenveen_thialf').x);
    expect(wx('heerenveen_thialf').x).toBeLessThan(wx('almaty_medeo').x);
    // Latitude checks: Calgary north of Salt Lake City; Heerenveen north of Almaty
    expect(wx('calgary_oval').y).toBeLessThan(wx('salt_lake_utah').y);
    expect(wx('heerenveen_thialf').y).toBeLessThan(wx('almaty_medeo').y);
  });
});
