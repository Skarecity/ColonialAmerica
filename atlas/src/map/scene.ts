// One moment of the atlas: everything the five layers tell the map to draw in a year.
import type { AtlasData } from '../data/load.ts';
import * as crossings from './layers/crossings.ts';
import * as events from './layers/events.ts';
import * as land from './layers/land.ts';
import * as people from './layers/people.ts';
import * as trade from './layers/trade.ts';
import type { Scene } from './marks.ts';

export const sceneAt = (data: AtlasData, year: number, good: string | null): Scene => ({
  year, people: people.view(data, year), land: land.view(data, year), routes: trade.view(data, year, good), crossings: crossings.view(data, year), events: events.view(data, year),
});
