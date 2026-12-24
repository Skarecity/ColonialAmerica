/**
 * Sea ways between places, for the curved ribbons of the map. They are drawings of a direction: from where, through which passage, to
 * where. No source gives these courses, and none is the track of a voyage. The page of a goods line says so.
 *
 * The ways of 1788 were drawn by hand and stand here as they were. Every other way runs through a hand-made net of points at sea, by the
 * shortest way between the ports of its two places, and is then bent like a draughtsman's batten, in the clear water round those points.
 * Each way keeps to the right-hand side of its water, so that ways there and back lie side by side.
 * Europe and Africa lie beyond the map. A way to or from them stops at its eastern edge, heading for them.
 */
import { project, unproject } from '../model/projection.ts';
import type { LonLat } from './kit/view.ts';

type Point = [x: number, y: number];
interface Spot { id: string; lon: number; lat: number }

/** Points at sea: longitude, latitude, and how many kilometres of clear water lie round each (1500 stands for that or more). */
const SEA: Record<string, [lon: number, lat: number, clear: number]> = {
  // Florida and the Gulf
  yucatan: [-85.4, 21.9, 41], cuba_nw: [-84.4, 23.25, 72], havana_n: [-82.4, 23.6, 52], keys: [-80.35, 24.25, 79], florida_s: [-79.75, 25.5, 40],
  florida_n: [-79.6, 27.4, 57], florida_out: [-78.4, 29.6, 237], gulf_e: [-87.2, 25.3, 415], gulf_s: [-88.5, 23.3, 148], gulf_w: [-93, 21.6, 250],
  // Cuba and Hispaniola, north side
  old_w: [-80.3, 23.48, 40], old_1: [-78.7, 23.02, 50], old_2: [-77.35, 22.42, 47], old_3: [-75.9, 21.5, 45], old_e: [-74.6, 20.75, 22],
  tortuga_n: [-72.8, 20.5, 51], caicos_s: [-72.55, 20.95, 51], caicos: [-72.72, 21.5, 18], caicos_n: [-72.35, 22.4, 38],
  crooked_s: [-74.3, 21.4, 68], crooked: [-74.67, 22.55, 26], crooked_n: [-74.4, 23.35, 52], eleuthera_n: [-76.85, 25.68, 17],
  hisp_n1: [-71, 20.4, 58], hisp_n2: [-69.2, 20.1, 88], mona_n: [-67.9, 19.1, 70], pr_n: [-66.2, 19, 65], virgin_n: [-64.95, 19.1, 67],
  // Passages from west to east
  windward_s: [-74.75, 19.2, 77], windward: [-73.87, 20.1, 27], mona_nw: [-67.78, 18.62, 51], mona: [-67.52, 18.15, 31],
  virgin_p: [-65.15, 18.25, 12], virgin_pn: [-65.16, 18.52, 23], anegada: [-63.78, 18.6, 33], anegada_s: [-63.6, 18.15, 36],
  anegada_n: [-63.7, 19.3, 90], kitts_n: [-62.75, 17.55, 19], kitts_ne: [-62.35, 18.1, 48], antigua_w: [-62.2, 17.35, 39],
  barbuda_w: [-62.15, 17.9, 35], guadeloupe_n: [-61.55, 16.73, 29], guadeloupe_ne: [-60.9, 17.05, 72], cabrits: [-61.63, 15.5, 14],
  dominica_nw: [-61.8, 15.69, 25], dominica_n: [-61.45, 15.735, 13], dominica_ne: [-60.55, 15.7, 66], dominica_s: [-61.2, 15.04, 21],
  dominica_sw: [-61.52, 15.02, 27], pelee: [-61.41, 15.02, 22], martinique_n: [-61.12, 15.1, 20],
  martinique_ne: [-60.3, 14.9, 57], marie_w: [-61.47, 15.97, 11],
  desirade: [-60.75, 16.08, 36], tobago_se: [-60.42, 11.05, 28], stlucia_n: [-60.95, 14.25, 18], stlucia_s: [-61.03, 13.53, 23],
  stvincent_s: [-61.1, 13.1, 9], bequia_n: [-61.22, 13.075, 4], bequia_w: [-61.37, 13.08, 14], grenada_s: [-61.7, 11.7, 38],
  grenada_sw: [-61.87, 11.95, 10], tobago_n: [-60.7, 11.75, 53], tobago_s: [-60.85, 10.98, 19], bocas: [-61.85, 10.85, 14], bocas_in: [-61.8, 10.65, 14],
  // South of the great islands
  croix_w: [-65.05, 17.86, 19], vieques_s: [-65.5, 17.85, 30], gonave_n: [-73.5, 19.2, 36], navassa_e: [-74.78, 18.42, 27],
  dame_marie: [-74.65, 18.9, 41], st_marc: [-72.88, 18.97, 11],
  croix_s: [-64.6, 17.35, 47], croix_ne: [-64.55, 17.84, 7], croix_e: [-64.43, 17.72, 12], croix_sw: [-65.03, 17.6, 16],
  croix_n: [-64.75, 17.98, 23], rico_s: [-66.4, 17.5, 56], mona_s: [-67.7, 17.5, 71], mona_se: [-67.55, 17.85, 35],
  saona_s: [-68.7, 17.65, 59], domingo_s: [-69.9, 17.8, 59], beata: [-71.5, 17.15, 50], tiburon: [-74, 17.6, 55], jamaica_e: [-75.7, 17.7, 52],
  morant: [-76.25, 17.68, 24], portland: [-77.2, 17.55, 19], jamaica_ne: [-75.4, 18.6, 41], jamaica_s: [-77.7, 17.4, 57],
  jamaica_w: [-79.3, 17.9, 99], cayman_s: [-81.8, 18.85, 66], cayman_w: [-84, 20.3, 173],
  // Leeward of the small islands
  saba_n: [-63.35, 17.95, 24], saba_w: [-63.75, 17.35, 58], statia_s: [-63.05, 17.15, 31], nevis_s: [-62.68, 16.93, 23], nevis_se: [-62.45, 17, 13],
  nevis_e: [-62.36, 17.18, 17], statia_ch: [-62.905, 17.44, 6], montserrat_e: [-61.98, 16.82, 18], antigua_sw: [-62.03, 17.02, 13],
  montserrat_w: [-62.6, 16.5, 43], guadeloupe_w: [-62.1, 15.9, 37], dominica_w: [-61.75, 15.2, 35], martinique_w: [-61.45, 14.5, 33],
  stvincent_w: [-61.55, 13.5, 36], grenada_w: [-62.1, 12.3, 39],
  // Caribbean basin and the southern mainland
  basin_e: [-64.5, 15.4, 90], basin_se: [-64, 13.4, 200], basin_1: [-67.5, 15, 353], basin_2: [-71, 14.8, 289], basin_3: [-74.5, 15.2, 363],
  basin_4: [-77.5, 13.5, 360], basin_s: [-78.6, 11.3, 223], cartagena_n: [-75.9, 11.5, 106], guajira: [-72, 13.1, 86], aruba_n: [-70.35, 13.05, 60],
  curacao_n: [-68.9, 12.75, 52], curacao_w: [-69.4, 12.25, 23], curacao_e: [-68.35, 11.85, 24], roques_s: [-66.7, 11.4, 46],
  testigos: [-63.9, 11.5, 41], aruba_nw: [-70.25, 12.7, 20], margarita_n: [-64.4, 12.1, 33], gracias: [-82.4, 16.8, 157], honduras: [-85, 16.75, 85],
  // Windward side of the islands and the Guianas
  trinidad_e: [-60.3, 10.4, 63], tobago_e: [-60, 11.4, 50], barbados_s: [-59.75, 12.8, 38], barbados_w: [-60.25, 13.2, 57],
  barbados_n: [-59.85, 13.65, 45], martinique_e: [-60.2, 14.6, 60], dominica_e: [-60, 15.4, 114], antigua_e: [-60.4, 17.8, 126],
  leeward_ne: [-61.4, 19, 165], orinoco: [-59.6, 8.9, 59], essequibo_n: [-58.2, 7.6, 39], berbice_n: [-57.2, 6.9, 68], suriname_n: [-55.2, 6.8, 106],
  cayenne_n: [-52, 5.7, 90], amapa: [-49.2, 3.6, 181], amazon: [-46.5, 0.6, 174], maranhao_n: [-43.6, -1.5, 98], roque: [-35.3, -4.3, 110],
  recife_e: [-34.2, -8, 60], bahia_e: [-37.4, -13.2, 90], porto_seguro: [-37.4, -15.7, 141], abrolhos: [-37.6, -18.3, 160],
  espirito_santo: [-39, -21.2, 148], frio: [-41.4, -23.8, 116], santos_n: [-44.2, -26.3, 299], santos_e: [-47, -29, 167],
  rio_grande_e: [-50.4, -32.6, 140], plate: [-54.3, -35.8, 111], plate_in: [-56.4, -35.25, 41],
  // Open Atlantic
  east_1: [-58.3, 11.5, 212], east_2: [-57.4, 14.5, 254], east_3: [-57.8, 18, 364], north_1: [-61.5, 22, 461], north_2: [-65.5, 22.5, 478],
  north_3: [-69, 23, 273], north_4: [-72, 25.2, 264], north_5: [-75, 27.2, 199], north_6: [-60, 26.5, 811], north_7: [-65.5, 27.5, 572],
  north_8: [-70.5, 28.7, 651], north_9: [-76, 30.8, 391], north_10: [-67.5, 33.6, 276], north_11: [-73.6, 33.6, 249], east_4: [-55.5, 25, 1077],
  trunk_1: [-59, 31.5, 511], trunk_2: [-53, 37.2, 951], trunk_3: [-43.8, 42.6, 901], trunk_4: [-32.2, 46.7, 783], azores_1: [-53, 35.4, 1083],
  azores_2: [-40, 36.6, 783], azores_3: [-31.5, 36.4, 318], azores_s: [-25.2, 36.45, 56], bermuda_s: [-65.2, 30.7, 187],
  bermuda_n: [-62.5, 34.1, 281], line_1: [-31, -1, 283], line_2: [-33, 14, 782], line_3: [-33, 28, 1200],
  // North American coast
  charleston_e: [-78.6, 32.3, 104], hatteras: [-73, 35, 219], chesapeake_e: [-74.6, 36.8, 112], delaware_e: [-73.6, 37.8, 137],
  york_e: [-72.6, 39.7, 112], stream: [-67.2, 37.7, 456], cod_n: [-69.6, 42.3, 49], cod_e: [-69, 40.8, 95], newport_s: [-71.2, 40.8, 48],
  scotia_s: [-64.2, 43.3, 79], banks: [-52.3, 45.6, 131],
  // The far side of the Atlantic
  gate_north: [-19.75, 49.24, 708], gate_france: [-20.02, 48.41, 744], gate_portugal: [-22.8, 37.7, 197], gate_spain: [-22.94, 37.2, 178],
  gate_islands: [-25.3, 25.5, 676], soundings: [-8, 48.7, 151], channel: [-2.2, 49.95, 23], dover: [1.6, 51.1, 22], north_sea: [5.5, 54.6, 120],
  skagen: [10, 57.95, 37], jutland: [6.8, 56.8, 109], kattegat: [11.4, 57.1, 33], oresund: [12.3, 56.35, 22], finisterre: [-10.3, 43.4, 101],
  roca: [-10.3, 38.6, 67], holland: [3.4, 52.7, 93], st_vincent_cape: [-9.6, 36.7, 60], madeira_e: [-13.5, 32, 283], blanco: [-18.6, 21, 143],
  verde: [-18.4, 14.6, 85], bulge: [-15.5, 7.2, 250], palmas: [-7.8, 3.4, 124], bights: [5, 2.5, 251], congo: [9.5, -5, 211],
  good_hope: [16, -36, 336], agulhas: [24, -36, 222], natal: [33, -31.5, 200], mozambique: [37.5, -24, 200],
};

/** The water off each port, and off the rivers and coasts that served as one. */
const PORTS: Record<string, LonLat> = {
  kingston: [-76.78, 17.86], cap_francais: [-72.19, 19.84], port_au_prince: [-72.45, 18.63], santo_domingo_town: [-69.88, 18.42],
  puerto_plata: [-70.69, 19.85], havana: [-82.36, 23.2], santiago: [-75.87, 19.93], san_juan: [-66.12, 18.52], guayama: [-66.1, 17.9],
  ponce: [-66.62, 17.92], nassau: [-77.35, 25.12], abaco: [-76.9, 26.65], long_island: [-74.88, 23.25], st_george: [-64.6, 32.35],
  christiansted: [-64.7, 17.8], charlotte_amalie: [-64.93, 18.31], road_town: [-64.66, 18.47], the_valley: [-63.1, 18.24], marigot: [-63.1, 18.08],
  oranjestad: [-63.02, 17.48], basseterre: [-62.74, 17.27], charlestown: [-62.65, 17.13], plymouth: [-62.24, 16.7], st_johns: [-61.9, 17.14],
  codrington: [-61.88, 17.62], pointe_a_pitre: [-61.54, 16.17], roseau: [-61.41, 15.29], saint_pierre: [-61.2, 14.73], castries: [-61.02, 14.02],
  kingstown: [-61.24, 13.12], baliceaux: [-61.12, 12.94], bridgetown: [-59.65, 13.09], st_georges: [-61.78, 12.05], scarborough: [-60.74, 11.16],
  port_of_spain: [-61.55, 10.66], willemstad: [-68.95, 12.08], oranjestad_aruba: [-70.07, 12.52], kralendijk: [-68.3, 12.15],
  essequibo_mouth: [-58.42, 7.05], demerara_mouth: [-58.2, 6.95], berbice_mouth: [-57.5, 6.42], suriname_mouth: [-55.2, 6.1],
  cayenne_town: [-52.28, 5], veracruz: [-96.05, 19.2], campeche: [-90.65, 19.9], roatan: [-86.3, 16.48], portobelo: [-79.67, 9.6],
  cartagena: [-75.6, 10.4], la_guaira: [-66.93, 10.64], mississippi: [-89.35, 28.85], pensacola: [-87.3, 30.25], charleston: [-79.8, 32.7],
  chesapeake_mouth: [-75.85, 36.95], delaware_mouth: [-74.95, 38.8], new_york_bay: [-73.95, 40.48], newport: [-71.38, 41.4], boston: [-70.9, 42.35],
  halifax: [-63.5, 44.55], st_johns_newfoundland: [-52.62, 47.56], belem: [-47.6, -0.4], sao_luis: [-44.2, -2.35], recife: [-34.83, -8.05],
  salvador: [-38.55, -13.05], rio: [-43.15, -23.1], buenos_aires: [-58.1, -34.6], london: [1.3, 51.55], texel: [4.55, 53], hamburg: [8.4, 54.02],
  copenhagen: [12.72, 55.72], bordeaux: [-1.4, 45.6], lisbon: [-9.5, 38.62], cadiz: [-6.45, 36.55], canaries: [-15.6, 28.6], senegambia: [-17, 13.6],
  sierra_leone: [-13.5, 8.4], windward_coast: [-8.6, 4.6], gold_coast: [-1.2, 4.9], bight_of_benin: [2.1, 6.15], bight_of_biafra: [7.1, 4.1],
  west_central_africa: [11.9, -6.1], southeast_africa: [40.95, -15.1], africa: [-18.5, 10],
};

/** Groups of islands with no port of their own. Their ways begin and end at the group's own mark on the map. */
const GROUPS = ['british_west_indies', 'french_caribbean', 'foreign_caribbean', 'west_indies', 'leeward_islands', 'ceded_islands', 'martinique_guadeloupe', 'bermuda_bahamas'];

/** Which points join, in chains. The ways out of Guadeloupe, of Martinique and from Jamaica to Port-au-Prince take the channels that they do
 *  so that goods never run along the strokes that stand for captives. */
const CHAINS = [
  'kingston portland jamaica_s jamaica_w cayman_s cayman_w yucatan cuba_nw havana_n keys florida_s florida_n florida_out north_9',
  'havana havana_n old_w old_1 old_2 old_3 old_e tortuga_n hisp_n1 hisp_n2 mona_n pr_n virgin_n anegada_n leeward_ne', 'havana cuba_nw',
  'keys old_w', 'yucatan gulf_e mississippi', 'gulf_e pensacola', 'gulf_e cuba_nw gulf_s', 'yucatan gulf_s gulf_w veracruz', 'gulf_s gulf_e',
  'gulf_w campeche', 'kingston morant jamaica_e jamaica_ne windward_s windward old_e', 'windward tortuga_n',
  'windward crooked_s crooked crooked_n north_4', 'tortuga_n caicos_s caicos caicos_n north_3', 'caicos_n north_4', 'cap_francais tortuga_n',
  'cap_francais hisp_n1', 'cap_francais caicos_s', 'port_au_prince st_marc gonave_n windward_s', 'gonave_n dame_marie navassa_e jamaica_e',
  'puerto_plata hisp_n1', 'puerto_plata hisp_n2',
  'santiago windward_s', 'santiago jamaica_ne', 'san_juan pr_n', 'san_juan virgin_n', 'guayama vieques_s croix_w christiansted', 'guayama rico_s',
  'ponce guayama', 'vieques_s croix_s', 'charlotte_amalie virgin_p', 'charlotte_amalie croix_n', 'ponce rico_s',
  'christiansted croix_n virgin_p virgin_pn virgin_n', 'christiansted croix_ne croix_e croix_s', 'croix_w croix_sw croix_s', 'croix_sw basin_1',
  'road_town virgin_n', 'long_island crooked_n', 'long_island crooked',
  'nassau eleuthera_n north_5', 'eleuthera_n north_4', 'abaco north_5', 'abaco north_9', 'st_george trunk_1', 'st_george north_10',
  'st_george north_7', 'jamaica_e tiburon beata domingo_s saona_s mona_s rico_s croix_s saba_w statia_s nevis_s', 'guadeloupe_n guadeloupe_ne',
  'beata mona_s', 'mona_s mona_se mona mona_nw mona_n', 'santo_domingo_town domingo_s', 'santo_domingo_town saona_s',
  'croix_s anegada_s anegada anegada_n', 'croix_n anegada_s', 'croix_n anegada', 'saba_n anegada_s', 'saba_n oranjestad', 'saba_w saba_n',
  'oranjestad statia_s', 'basseterre statia_s', 'basseterre statia_ch kitts_n kitts_ne leeward_ne', 'basseterre nevis_s',
  'charlestown nevis_s', 'charlestown statia_s', 'plymouth nevis_s', 'plymouth montserrat_w',
  'nevis_s nevis_se nevis_e antigua_w barbuda_w leeward_ne', 'guadeloupe_n montserrat_e nevis_e', 'statia_s statia_ch kitts_n',
  'montserrat_e antigua_w', 'kitts_ne barbuda_w', 'st_johns antigua_w', 'st_johns antigua_sw guadeloupe_n', 'antigua_sw montserrat_e',
  'antigua_sw antigua_w', 'codrington barbuda_w', 'the_valley anegada_n', 'marigot anegada_s',
  'nevis_s montserrat_w guadeloupe_w dominica_w martinique_w stvincent_w grenada_w margarita_n',
  'guadeloupe_w dominica_nw dominica_n dominica_ne dominica_e', 'dominica_w dominica_sw dominica_s dominica_e', 'martinique_w pelee',
  'martinique_w stlucia_n martinique_e', 'martinique_w stlucia_s barbados_n', 'stvincent_w stlucia_s', 'stvincent_s barbados_w barbados_n',
  'grenada_w grenada_s tobago_n tobago_e', 'grenada_s margarita_n', 'tobago_s grenada_s', 'tobago_s trinidad_e', 'bocas grenada_s',
  'port_of_spain bocas_in bocas margarita_n', 'pointe_a_pitre marie_w dominica_n', 'desirade dominica_e', 'desirade antigua_e', 'desirade east_3',
  'desirade dominica_ne', 'roseau dominica_w', 'dominica_w cabrits dominica_nw', 'roseau cabrits', 'roseau dominica_sw',
  'saint_pierre pelee martinique_n martinique_ne east_3', 'saint_pierre dominica_w', 'saint_pierre martinique_w', 'castries stlucia_n', 'castries martinique_w',
  'stvincent_s bequia_n bequia_w stvincent_w', 'kingstown stvincent_s', 'kingstown stvincent_w', 'baliceaux stvincent_s', 'bequia_w grenada_w',
  'bequia_w ceded_islands', 'baliceaux barbados_w', 'bridgetown barbados_w', 'bridgetown barbados_s', 'barbados_s tobago_e', 'barbados_s east_1',
  'barbados_w tobago_e', 'st_georges grenada_w', 'st_georges grenada_sw grenada_s', 'scarborough tobago_se tobago_e', 'tobago_se trinidad_e',
  'scarborough tobago_s', 'curacao_n aruba_n guajira cartagena_n cartagena', 'willemstad curacao_w curacao_n',
  'willemstad curacao_e roques_s testigos grenada_w', 'testigos grenada_s', 'margarita_n testigos', 'curacao_w aruba_n',
  'oranjestad_aruba aruba_nw aruba_n', 'kralendijk curacao_e', 'la_guaira roques_s', 'curacao_n margarita_n', 'cartagena_n basin_s portobelo',
  'basin_4 gracias honduras roatan', 'basin_3 jamaica_e', 'basin_3 jamaica_s', 'basin_4 jamaica_s', 'basin_4 jamaica_w', 'gracias jamaica_w',
  'gracias jamaica_s', 'basin_2 beata', 'basin_2 tiburon', 'basin_1 mona_s', 'basin_1 rico_s', 'basin_1 croix_s', 'basin_1 saona_s',
  'basin_e croix_s', 'basin_e saba_w', 'basin_e montserrat_w', 'basin_e guadeloupe_w', 'basin_e dominica_w', 'basin_se dominica_w',
  'basin_se martinique_w', 'basin_se stvincent_w', 'basin_se grenada_w', 'basin_se margarita_n', 'basin_se curacao_n', 'guajira tiburon',
  'trinidad_e tobago_e',
  'trinidad_e orinoco essequibo_n berbice_n suriname_n cayenne_n amapa amazon maranhao_n roque recife_e bahia_e porto_seguro abrolhos espirito_santo frio santos_n santos_e rio_grande_e plate plate_in buenos_aires',
  'tobago_e orinoco', 'tobago_e essequibo_n', 'barbados_s orinoco', 'barbados_s essequibo_n', 'essequibo_mouth essequibo_n',
  'demerara_mouth essequibo_n', 'demerara_mouth berbice_n', 'berbice_mouth berbice_n', 'suriname_mouth suriname_n', 'cayenne_town cayenne_n',
  'belem amazon', 'sao_luis maranhao_n', 'recife recife_e', 'salvador bahia_e', 'rio frio', 'recife_e line_1 line_2 line_3 azores_3', 'roque line_1',
  'barbados_w martinique_e', 'barbados_n martinique_e', 'antigua_e guadeloupe_ne', 'antigua_e dominica_ne', 'antigua_e dominica_e',
  'antigua_e leeward_ne', 'trunk_1 trunk_2 trunk_3 trunk_4', 'azores_1 azores_2 azores_3', 'trunk_2 azores_2', 'charleston charleston_e',
  'chesapeake_mouth chesapeake_e', 'delaware_mouth delaware_e', 'new_york_bay york_e', 'newport newport_s york_e', 'newport_s cod_e',
  'boston cod_n cod_e', 'halifax scotia_s', 'st_johns_newfoundland banks', 'st_johns_newfoundland trunk_4', 'cod_e scotia_s banks trunk_3',
  'scotia_s trunk_3', 'banks trunk_4', 'florida_out charleston_e', 'charleston_e north_9', 'charleston_e hatteras', 'basin_3 morant',
  'basin_3 portland', 'british_west_indies basin_1', 'british_west_indies mona_s', 'british_west_indies basin_2', 'british_west_indies rico_s',
  'french_caribbean mona_s', 'french_caribbean rico_s', 'french_caribbean basin_1', 'french_caribbean croix_s', 'foreign_caribbean anegada_s',
  'foreign_caribbean croix_s', 'foreign_caribbean saba_w', 'west_indies basin_1', 'west_indies basin_2', 'west_indies domingo_s',
  'west_indies mona_s', 'leeward_islands nevis_s', 'leeward_islands nevis_e', 'leeward_islands montserrat_e', 'leeward_islands antigua_w',
  'ceded_islands stvincent_w', 'ceded_islands grenada_w', 'ceded_islands basin_se', 'ceded_islands stlucia_s', 'martinique_guadeloupe dominica_w',
  'martinique_guadeloupe guadeloupe_w', 'martinique_guadeloupe basin_e', 'bermuda_bahamas north_8', 'bermuda_bahamas north_7',
  'bermuda_bahamas north_9', 'bermuda_bahamas north_10', 'bermuda_bahamas north_5', 'bermuda_bahamas north_4',
  'trunk_4 gate_north soundings channel dover holland north_sea jutland skagen kattegat oresund copenhagen', 'trunk_4 gate_france bordeaux',
  'dover london', 'holland texel north_sea', 'north_sea hamburg', 'soundings bordeaux', 'soundings finisterre roca st_vincent_cape cadiz',
  'roca lisbon', 'azores_3 gate_portugal roca', 'azores_3 azores_s gate_spain st_vincent_cape', 'gate_islands canaries blanco',
  'st_vincent_cape madeira_e blanco verde bulge palmas bights congo good_hope agulhas natal mozambique southeast_africa', 'verde senegambia',
  'verde africa bulge', 'bulge sierra_leone', 'bulge windward_coast', 'africa sierra_leone', 'africa senegambia', 'palmas windward_coast',
  'palmas gold_coast', 'bights bight_of_benin', 'bights bight_of_biafra', 'bights gold_coast', 'congo west_central_africa', 'gate_islands line_3',
  'gate_islands east_4', 'gate_islands antigua_e', 'gate_islands leeward_ne', 'sea_gate east_1', 'sea_gate east_2', 'sea_gate east_3',
  'sea_gate east_4', 'sea_gate antigua_e', 'sea_gate leeward_ne', 'sea_gate dominica_e', 'sea_gate martinique_e', 'sea_gate barbados_s',
  'sea_gate tobago_e', 'sea_gate trinidad_e', 'sea_gate essequibo_n', 'sea_gate berbice_n', 'sea_gate suriname_n', 'sea_gate cayenne_n',
  'sea_gate amapa', 'sea_gate amazon', 'sea_gate maranhao_n', 'sea_gate roque', 'sea_gate recife_e', 'sea_gate bahia_e', 'sea_gate abrolhos',
  'sea_gate frio', 'sea_gate north_6', 'sea_gate north_7 charleston_e', 'sea_gate bermuda_s chesapeake_e', 'sea_gate bermuda_n delaware_e',
  'bermuda_n stream york_e', 'stream newport_s', 'plymouth nevis_se',
];
/** Open water: here every point joins every other. */
const OPEN = [
  'basin_1 basin_2 basin_3 basin_4 basin_s cartagena_n guajira aruba_n', 'basin_1 basin_2 basin_e basin_se curacao_n aruba_n',
  'east_2 barbados_n martinique_e dominica_e antigua_e east_3',
  'east_1 east_2 tobago_e trinidad_e orinoco essequibo_n berbice_n suriname_n cayenne_n barbados_s', 'east_2 east_3 east_4 suriname_n cayenne_n',
  'antigua_e leeward_ne guadeloupe_ne east_3 east_4 north_6 trunk_1',
  'leeward_ne anegada_n virgin_n pr_n mona_n hisp_n2 north_1 north_2 north_3 north_6 north_7',
  'north_1 north_2 north_3 north_4 north_5 north_6 north_7 north_8 north_9 north_10 trunk_1 east_4', 'north_5 north_8 north_9 north_10 north_11',
  'trunk_1 trunk_2 azores_1 east_4 north_10', 'north_8 north_9 north_10 north_11 hatteras chesapeake_e delaware_e york_e cod_e scotia_s',
  'trunk_2 azores_1 north_10 hatteras chesapeake_e delaware_e york_e cod_e', 'banks cod_e york_e trunk_2 scotia_s',
];

/** The port of each place that is not itself the name of a port. The slave trade's own groups of landing places are here too. A place in
 *  neither list uses the port nearest to it. */
const PORT_OF: Record<string, string> = {
  jamaica: 'kingston', port_royal_jamaica: 'kingston', saint_domingue: 'cap_francais', le_cap: 'cap_francais', santo_domingo: 'santo_domingo_town', santo_domingo_city: 'santo_domingo_town',
  cuba: 'havana', puerto_rico: 'san_juan', puerto_rico_trinidad: 'san_juan', trinidad: 'port_of_spain', tobago: 'scarborough', trinidad_tobago: 'scarborough',
  st_croix: 'christiansted', danish_west_indies: 'christiansted', st_thomas: 'charlotte_amalie', tortola: 'road_town', st_eustatius: 'oranjestad', curacao: 'willemstad',
  dutch_antilles: 'willemstad', dutch_caribbean: 'willemstad', aruba: 'oranjestad_aruba', bonaire: 'kralendijk', st_kitts: 'basseterre', nevis: 'charlestown', montserrat: 'plymouth',
  montserrat_nevis: 'plymouth', antigua: 'st_johns', barbuda: 'codrington', guadeloupe: 'pointe_a_pitre', dominica: 'roseau', martinique: 'saint_pierre', st_lucia: 'castries',
  st_vincent: 'kingstown', barbados: 'bridgetown', grenada: 'st_georges', other_british_caribbean: 'british_west_indies', french_caribbean_unspecified: 'french_caribbean',
  essequibo: 'essequibo_mouth', demerara: 'demerara_mouth', berbice: 'berbice_mouth', guianas: 'demerara_mouth', british_guiana: 'demerara_mouth', suriname: 'suriname_mouth',
  dutch_guianas: 'suriname_mouth', cayenne: 'cayenne_town', french_guiana: 'cayenne_town', bahamas: 'nassau', bermuda: 'st_george',
  spanish_america: 'cartagena', other_spanish_americas: 'cartagena', spanish_circum_caribbean: 'cartagena', panama_cartagena: 'portobelo', central_mexico: 'veracruz', new_spain: 'veracruz',
  central_america: 'roatan', venezuela: 'la_guaira', louisiana_illinois: 'mississippi', gulf_states: 'mississippi', florida: 'pensacola',
  carolinas_georgia: 'charleston', chesapeake: 'chesapeake_mouth', british_north_america: 'delaware_mouth', united_states: 'delaware_mouth', u_s_a_unspecified: 'delaware_mouth',
  northern_u_s: 'new_york_bay', new_york: 'new_york_bay', rhode_island: 'newport', new_england: 'boston', acadia_nova_scotia: 'halifax', newfoundland: 'st_johns_newfoundland',
  brazil: 'salvador', brazil_unspecified: 'salvador', bahia: 'salvador', pernambuco: 'recife', maranhao_para: 'sao_luis', amazonia: 'sao_luis', south_east_brazil: 'rio', rio_sao_paulo_south: 'rio',
  rio_de_la_plata: 'buenos_aires', england: 'london', scotland: 'london', france: 'bordeaux', spain: 'cadiz', portugal: 'lisbon', europe: 'lisbon', netherlands: 'texel', amsterdam: 'texel',
  denmark: 'copenhagen', northern_europe: 'hamburg', atlantic_islands: 'canaries', west_africa: 'africa', african_origins: 'africa',
};

/** Ways whose records name other ports than those the places mostly used. The way back uses the same. */
const PORTS_OF_PAIR: Record<string, [from: string, to: string]> = {
  'danish_west_indies>puerto_rico_trinidad': ['christiansted', 'guayama'], // people who fled over the strait
  'puerto_rico_trinidad>st_croix': ['guayama', 'christiansted'],
  'puerto_rico>foreign_caribbean': ['ponce', 'foreign_caribbean'], // the southern towns' unlawful trade
  'dutch_antilles>leeward_islands': ['oranjestad', 'basseterre'], // from St Eustatius to St Kitts
  'ceded_islands>central_america': ['baliceaux', 'roatan'], // the Garifuna, put ashore on Roatán
  'bermuda_bahamas>santo_domingo': ['long_island', 'puerto_plata'], // the Lucayans, taken from the Bahamas
  'bahamas>santo_domingo': ['long_island', 'puerto_plata'], // the same people: the map gives the Bahamas as their home
  // The record names no port. This end only keeps the captives clear of the sugar lane, so that they can be counted.
  'jamaica>saint_domingue': ['kingston', 'port_au_prince'],
  'new_york>bermuda_bahamas': ['new_york_bay', 'abaco'], // loyalists bound for Abaco
};

/** Not ways over the sea, but for the last. People who escaped inland, cattle driven over the border, and people put aboard in Africa and
 *  landed there again, nobody knows where along its coast. */
const OTHER_WAYS: Record<string, LonLat[]> = {
  'panama_cartagena>maroons': [[-79.6, 9.42], [-79.38, 9.36], [-79.1, 9.17]],
  'suriname>maroons': [[-54.95, 5.6], [-54.72, 5.2], [-54.6, 4.7], [-54.68, 4.11]],
  'santo_domingo>saint_domingue': [[-71.36, 19.42], [-71.7, 19.53], [-72.02, 19.55]],
  'africa>africa': [[-14.5, 9], [-18, 9.5], [-20, 7.5], [-17, 5.5], [-12.5, 6.5]],
  'africa>african_origins': [[-14.5, 9], [-18, 9.5], [-20, 7.5], [-17, 5.5], [-12.5, 6.5]],
};

/** Where ways from each part of Africa come round its western bulge, as a latitude at 17 degrees west. They are set further apart than
 *  they were, so that each can be followed. */
const AFRICA: Record<string, number> = { senegambia: 14.2, sierra_leone: 9.8, windward_coast: 6.8, gold_coast: 4.2, bight_of_benin: 1.8, bight_of_biafra: -0.6, west_central_africa: -5, southeast_africa: -9, africa: 8 };
const REGIONS = Object.keys(AFRICA).filter((id) => id !== 'africa');
/** The other ports beyond the ocean. */
const EUROPE = new Set(['london', 'texel', 'hamburg', 'copenhagen', 'bordeaux', 'lisbon', 'cadiz', 'canaries']);
/** The map's eastern edge, in map units, and where its middle meridian lies. */
const [EDGE, MIDDLE] = [31.95, -60];
/** East of this line, in map units, the open Atlantic begins. */
const ISLANDS = 3;

/** Drawn by hand for 1788, from port to port, as style-frames/table/lines.ts lays them. Points are left out where that moves the curve by less
 *  than 2 km. Cuba's way keeps its first place: the Table moved it east of a way that is not here, and so over the island of Bimini. */
const DRAWN: Record<string, LonLat[]> = {
  'saint_domingue-france': [[-72.19, 19.82], [-72.42, 20.5], [-72.71, 21.32], [-72.68, 21.74], [-72.28, 22.59], [-72.01, 22.98], [-69.49, 26.06], [-68.44, 27.17], [-67.41, 28.11], [-66.01, 29.27], [-58.86, 34.72], [-57.47, 35.68], [-56.19, 36.49], [-52.53, 38.55], [-48.7, 40.43], [-46.77, 41.28], [-42.63, 42.89], [-38.03, 44.42], [-35.39, 45.2], [-29.01, 46.83], [-25.26, 47.57], [-20.02, 48.41]],
  'jamaica-britain-windward': [[-76.78, 17.86], [-76.22, 17.71], [-76.05, 17.72], [-75.94, 17.78], [-75.76, 18], [-75.51, 18.46], [-75.3, 18.75], [-75.05, 18.98], [-74.25, 19.55], [-73.85, 20], [-73.83, 20.28], [-74.16, 21.13], [-74.54, 21.94], [-74.68, 22.55], [-74.56, 22.99], [-74.12, 23.66], [-69.43, 28.05], [-66.84, 30.03], [-62.39, 33], [-60.09, 34.51], [-55.58, 37.28], [-48.27, 41.11], [-44.22, 42.91], [-39.14, 44.85], [-34.18, 46.46], [-30.25, 47.54], [-25.05, 48.63], [-19.68, 49.47]],
  'cuba-spain': [[-82.36, 23.19], [-81.4, 23.75], [-80.49, 24.14], [-80.2, 24.35], [-80.02, 24.59], [-79.72, 25.63], [-79.65, 26.99], [-79.11, 28.13], [-78.17, 29.23], [-77.27, 29.88], [-76.44, 30.3], [-75.3, 30.77], [-71.38, 32.04], [-69.79, 32.48], [-67.62, 33], [-60.44, 34.53], [-54.43, 35.62], [-49.27, 36.4], [-44.68, 36.89], [-39.55, 37.22], [-37.11, 37.27], [-30.5, 37.2], [-22.94, 37.2]],
  'tortola-britain': [[-64.66, 18.47], [-64.44, 19.32], [-63.72, 21.77], [-63.14, 23.89], [-62.66, 25.36], [-62.2, 26.45], [-61.03, 28.72], [-59.62, 30.85], [-57.48, 33.35], [-56.38, 34.46], [-54.17, 36.37], [-52.74, 37.44], [-49.54, 39.55], [-45.93, 41.57], [-42.11, 43.33], [-38.04, 44.88], [-35.66, 45.67], [-31.24, 46.97], [-27.31, 47.93], [-23.54, 48.64], [-19.75, 49.24]],
  'st_croix-denmark': [[-64.7, 17.8], [-64.95, 18.02], [-65.17, 18.36], [-65.15, 18.58], [-65, 19], [-63.52, 23.82], [-62.75, 25.89], [-61.39, 28.38], [-59.5, 31], [-58.23, 32.51], [-56.93, 33.89], [-55.78, 35], [-54.51, 36.1], [-53.07, 37.2], [-49.92, 39.32], [-46.34, 41.35], [-44.43, 42.3], [-40.57, 43.95], [-35.91, 45.6], [-31.24, 46.97], [-27.31, 47.93], [-23.54, 48.64], [-19.75, 49.24]],
  'st_eustatius-netherlands': [[-63.02, 17.48], [-63.67, 18.29], [-63.78, 18.55], [-63.78, 18.79], [-63.6, 19.5], [-63.3, 20.95], [-62.33, 25.02], [-61.6, 27.04], [-60.79, 28.86], [-59.82, 30.55], [-58.63, 32.11], [-57.84, 33], [-57.65, 33.22], [-55.33, 35.42], [-52.58, 37.56], [-49.16, 39.78], [-45.29, 41.88], [-41.23, 43.69], [-36.62, 45.36], [-31.99, 46.77], [-27.55, 47.88], [-23.54, 48.64], [-19.75, 49.24]],
  'st_kitts-britain': [[-62.74, 17.27], [-62.89, 17.35], [-62.9, 17.44], [-62.55, 17.72], [-62.25, 18.4], [-62.14, 18.89], [-61.96, 20.91], [-61.61, 23.96], [-61.49, 24.66], [-60.76, 28.15], [-60.3, 29.61], [-59.62, 31], [-58.34, 32.71], [-56.71, 34.36], [-54.12, 36.5], [-51.14, 38.62], [-47.29, 40.91], [-43.5, 42.78], [-39.32, 44.47], [-36.98, 45.28], [-32.11, 46.77], [-27.67, 47.88], [-23.66, 48.64], [-19.87, 49.24]],
  'antigua-britain': [[-61.9, 17.14], [-62.05, 17.4], [-62.1, 17.8], [-61.8, 18.7], [-61.31, 20.47], [-61.04, 22], [-60.75, 24.48], [-60.53, 25.96], [-60.18, 29.07], [-59.73, 30.53], [-58.95, 31.86], [-58.4, 32.56], [-56.78, 34.21], [-53.23, 37.09], [-49.73, 39.43], [-47.78, 40.58], [-45.71, 41.67], [-43.79, 42.59], [-41.67, 43.51], [-39.43, 44.38], [-34.69, 45.98], [-29.76, 47.36], [-25.81, 48.23], [-19.75, 49.24]],
  'montserrat_nevis-britain': [[-62.42, 16.97], [-62.27, 17.25], [-62.19, 17.87], [-61.67, 19.59], [-61.4, 20.8], [-60.96, 24.19], [-60.72, 25.66], [-60.31, 28.41], [-60.07, 29.41], [-59.72, 30.38], [-59.31, 31.15], [-58.27, 32.57], [-57.87, 33], [-57.51, 33.4], [-56.66, 34.22], [-55.57, 35.16], [-52.97, 37.2], [-51.28, 38.38], [-49.44, 39.55], [-47.48, 40.69], [-45.61, 41.67], [-43.69, 42.59], [-41.57, 43.51], [-39.33, 44.38], [-34.59, 45.98], [-29.66, 47.36], [-25.71, 48.23], [-19.65, 49.24]],
  'grenada-britain': [[-61.78, 12.05], [-61.72, 12.6], [-61.58, 13.16], [-61.45, 14.1], [-61.6, 14.9], [-61.85, 15.51], [-62, 16.08], [-61.95, 16.45], [-61.85, 16.55], [-61.4, 16.78], [-60.91, 17.14], [-60.7, 17.4], [-60.45, 18], [-59.99, 20.85], [-59.69, 25.15], [-59.71, 26.11], [-59.91, 28.75], [-59.87, 29.58], [-59.63, 30.69], [-59.19, 31.59], [-58.47, 32.58], [-58.09, 33], [-57.97, 33.14], [-56.83, 34.23], [-53.85, 36.62], [-51.9, 38.03], [-48.97, 39.9], [-46.76, 41.13], [-43.59, 42.69], [-39.89, 44.21], [-35.91, 45.6], [-32.98, 46.49], [-28.54, 47.66], [-24.05, 48.55], [-19.75, 49.25]],
  'dominica-atlantic': [[-61.41, 15.29], [-61.98, 15.95], [-61.95, 16.45], [-61.35, 16.78], [-60.76, 17.14], [-60.3, 17.61], [-60.11, 18], [-59.98, 18.61], [-59.67, 20.71], [-59.35, 25.15], [-59.37, 26.11], [-59.53, 27.92], [-59.53, 29.58], [-59.23, 30.85], [-58.56, 32.02], [-56.94, 33.82], [-53.04, 36.97], [-50.32, 38.85], [-47.44, 40.58], [-44.31, 42.2], [-41.11, 43.6], [-38.63, 44.55], [-36.05, 45.44], [-33.38, 46.27], [-29.18, 47.42], [-25.97, 48.13], [-23.71, 48.55], [-19.41, 49.25]],
  'st_vincent-atlantic': [[-61.24, 13.12], [-61.12, 13.09], [-60.79, 13.45], [-60.43, 14.57], [-60.33, 15.17], [-59.98, 17.46], [-59.72, 19.83], [-59.5, 22.69], [-59.4, 25.16], [-59.41, 25.65], [-59.81, 28.78], [-59.81, 29.59], [-59.62, 30.69], [-59.2, 31.59], [-58.37, 32.72], [-57.3, 33.82], [-55.04, 35.7], [-52.58, 37.56], [-50.66, 38.85], [-47.58, 40.69], [-43.38, 42.78], [-39.89, 44.21], [-35.91, 45.6], [-32.98, 46.49], [-28.54, 47.66], [-24.05, 48.55], [-19.75, 49.25]],
  'tobago-atlantic': [[-60.74, 11.16], [-60.45, 11.15], [-60.29, 11.46], [-60.21, 11.85], [-60.05, 15], [-59.62, 18.83], [-59.38, 21.43], [-59.2, 24.68], [-59.22, 25.49], [-59.31, 26.3], [-59.73, 28.78], [-59.77, 29.59], [-59.72, 30.23], [-59.61, 30.69], [-59.29, 31.44], [-58.73, 32.3], [-57.88, 33.27], [-57.31, 33.82], [-55.89, 35.03], [-53.07, 37.2], [-51.2, 38.5], [-49.35, 39.66], [-47.17, 40.91], [-45.08, 41.99], [-42.75, 43.06], [-40.34, 44.04], [-37.81, 44.96], [-34.94, 45.9], [-31.74, 46.84], [-28.78, 47.6], [-26.56, 48.08], [-22.01, 48.89], [-19.75, 49.25]],
  'barbados-britain': [[-59.65, 13.09], [-59.73, 13.21], [-59.78, 13.46], [-59.54, 14.21], [-59.46, 14.63], [-59.03, 20.93], [-58.89, 24.33], [-58.91, 24.99], [-59.02, 26.76], [-58.99, 28.03], [-58.88, 28.68], [-58.24, 30.52], [-57.23, 32.35], [-55.92, 34.04], [-54.22, 35.73], [-52.02, 37.5], [-49.45, 39.26], [-47.47, 40.47], [-45.62, 41.48], [-43.78, 42.39], [-41.85, 43.23], [-39.61, 44.11], [-37.03, 45.01], [-34.38, 45.85], [-29.51, 47.23], [-26.28, 48], [-24.02, 48.46], [-19.75, 49.23]],
  'essequibo_demerara-netherlands': [[-58.2, 6.95], [-58.02, 7.83], [-57.44, 8.51], [-56.73, 9.4], [-56.95, 12.52], [-56.99, 13.33], [-57.02, 15.09], [-56.92, 18.68], [-56.72, 21.98], [-56.4, 24.53], [-55.62, 27.83], [-55.24, 28.93], [-54.83, 29.88], [-53.93, 31.41], [-52.6, 33.11], [-50.81, 35], [-48.96, 36.69], [-47.02, 38.26], [-45.27, 39.5], [-42.18, 41.32], [-35.73, 44.38], [-33.1, 45.45], [-31.49, 46.02], [-29.76, 46.53], [-28.04, 46.95], [-26.2, 47.3], [-22.47, 47.8], [-18.79, 48.16]],
  'suriname-netherlands': [[-55.2, 6.1], [-54.98, 7.03], [-54.8, 8.28], [-54.57, 11.58], [-54.43, 15.51], [-54.11, 20.05], [-53.83, 21.84], [-53.2, 24.5], [-52.24, 27.4], [-51.66, 28.68], [-50.08, 31.44], [-48.08, 34.19], [-45.71, 36.79], [-43.63, 38.61], [-39.86, 41.33], [-35.59, 43.93], [-34.59, 44.49], [-32.9, 45.32], [-30.78, 46.15], [-29.37, 46.58], [-28.04, 46.91], [-24.88, 47.46], [-20.14, 48.01]],
  'africa-saint_domingue': [[-26.19, 12.84], [-29.01, 13.02], [-32.15, 13.32], [-36.29, 13.83], [-41.6, 14.61], [-46.59, 15.46], [-55.1, 17.25], [-61.04, 18.66], [-62.44, 19.02], [-63.2, 19.17], [-64.01, 19.25], [-65.9, 19.3], [-67.1, 19.52], [-68.44, 19.91], [-70.04, 20.3], [-70.42, 20.35], [-70.82, 20.34], [-71.8, 20.08], [-72.19, 19.84]],
  'africa-cuba': [[-26.17, 13.24], [-29.88, 13.49], [-34.59, 14.01], [-40.98, 14.91], [-47.44, 16.03], [-55.32, 17.69], [-55.91, 17.83], [-63, 19.44], [-63.8, 19.54], [-65.47, 19.62], [-66.3, 19.7], [-66.88, 19.82], [-68.61, 20.29], [-69.41, 20.42], [-70.05, 20.45], [-72.2, 20.44], [-74.42, 20.69], [-75.28, 21.1], [-76.04, 21.65], [-77.35, 22.47], [-78.06, 22.81], [-78.82, 23.08], [-80.41, 23.5], [-81, 23.55], [-81.4, 23.5], [-82.36, 23.2]],
  'africa-puerto_rico': [[-26.21, 12.54], [-30.1, 12.81], [-35.65, 13.45], [-40.98, 14.21], [-46.38, 15.12], [-54.44, 16.8], [-60.16, 18.2], [-62.77, 18.77], [-64.63, 18.98], [-65.2, 18.95], [-65.54, 18.84], [-66.12, 18.52]],
  'africa-jamaica': [[-26.38, 9.46], [-27, 9.49], [-31, 9.8], [-35.86, 10.33], [-38.42, 10.66], [-44.87, 11.52], [-55.96, 13.2], [-57.81, 13.48], [-59.24, 13.61], [-60.83, 13.51], [-61.21, 13.55], [-62.3, 13.82], [-64.17, 14.41], [-67.21, 15.46], [-68, 15.7], [-70.88, 16.49], [-72.46, 16.88], [-73.68, 17.14], [-76.03, 17.61], [-76.78, 17.83]],
  'africa-dominica': [[-26.29, 11.26], [-28.64, 11.4], [-32.95, 11.8], [-37.14, 12.3], [-46.39, 13.53], [-53.82, 14.58], [-58.7, 15.11], [-59.76, 15.15], [-61.15, 15.1], [-61.45, 15.17], [-61.41, 15.29]],
  'africa-martinique': [[-26.32, 10.66], [-28.64, 10.8], [-32.75, 11.18], [-45.3, 12.77], [-51.19, 13.57], [-56.75, 14.15], [-59.76, 14.3], [-60.76, 14.24], [-61.09, 14.32], [-61.2, 14.42], [-61.2, 14.73]],
  'africa-guadeloupe': [[-26.26, 11.75], [-28.85, 11.91], [-33.35, 12.36], [-51, 14.77], [-54.47, 15.27], [-59.35, 16.04], [-60.2, 16.08], [-61.4, 16.1], [-61.54, 16.19]],
  'africa-antigua': [[-26.24, 12.05], [-27.53, 12.12], [-31.57, 12.46], [-37.35, 13.16], [-48.53, 14.79], [-54.23, 15.74], [-55.93, 16.06], [-59.19, 16.65], [-60.01, 16.76], [-61.8, 16.91], [-61.92, 16.95], [-61.97, 17.08], [-61.9, 17.14]],
  'africa-st_kitts': [[-26.25, 11.95], [-27.53, 12.02], [-30.32, 12.24], [-33.76, 12.61], [-48.11, 14.59], [-53.47, 15.41], [-55.16, 15.71], [-55.93, 15.87], [-59.18, 16.5], [-59.97, 16.61], [-61.5, 16.78], [-62.4, 17], [-62.68, 17.02], [-62.77, 17.15], [-62.74, 17.27]],
  'africa-montserrat_nevis': [[-26.25, 11.9], [-29.91, 12.15], [-32.55, 12.41], [-36.07, 12.85], [-48.53, 14.58], [-54, 15.4], [-59.34, 16.42], [-61.71, 16.78], [-62.42, 16.97]],
  'africa-danish_west_indies': [[-26.25, 11.85], [-28.43, 11.98], [-32.35, 12.34], [-43.61, 13.85], [-53.29, 15.18], [-56.28, 15.73], [-60.92, 16.68], [-61.4, 16.72], [-61.62, 16.69], [-62, 16.58], [-62.56, 16.6], [-63.44, 16.89], [-64.2, 17.35], [-64.3, 17.49], [-64.5, 17.85], [-64.7, 17.8]],
  'africa-barbados': [[-26.35, 10.07], [-28.02, 10.17], [-31.38, 10.44], [-34.38, 10.76], [-42.82, 11.78], [-45.78, 12.08], [-51.99, 12.62], [-55.72, 12.82], [-55.96, 12.82], [-59.5, 12.95], [-59.68, 13.03], [-59.65, 13.09]],
  'africa-st_vincent': [[-26.37, 9.66], [-27.81, 9.75], [-31, 10], [-33.97, 10.33], [-43.41, 11.54], [-49.49, 12.14], [-54.96, 12.56], [-55.96, 12.59], [-58.89, 12.72], [-59.89, 12.85], [-61.24, 13.12]],
  'africa-grenada': [[-26.4, 8.97], [-29.69, 9.19], [-34.38, 9.66], [-41.8, 10.57], [-45.33, 10.92], [-49.05, 11.2], [-55.97, 11.6], [-61.11, 11.82], [-61.4, 11.85], [-61.85, 11.95], [-61.78, 12.05]],
  'africa-trinidad_tobago': [[-26.42, 8.58], [-28.02, 8.68], [-31.19, 8.92], [-33.97, 9.18], [-40.97, 9.93], [-44.44, 10.23], [-46.21, 10.35], [-58.67, 10.91], [-60.75, 11.02]],
  'africa-curacao': [[-26.41, 8.67], [-28.02, 8.77], [-31.38, 9.03], [-34.17, 9.32], [-42, 10.21], [-46, 10.57], [-55.97, 11.21], [-59.4, 11.4], [-61.11, 11.56], [-63.69, 11.88], [-65.99, 12.02], [-66.98, 12.02], [-67.54, 11.97], [-68.12, 11.85], [-68.47, 11.89], [-68.95, 12.08]],
  'africa-st_eustatius': [[-26.24, 12], [-29.23, 12.19], [-32.15, 12.47], [-36.49, 13], [-47.68, 14.57], [-54.7, 15.67], [-55.93, 15.92], [-59.34, 16.58], [-59.97, 16.66], [-61.34, 16.79], [-62.4, 16.99], [-62.75, 16.98], [-63, 17.2], [-63.02, 17.48]],
  'africa-demerara': [[-26.52, 5.56], [-27.87, 5.63], [-30.79, 5.88], [-33.39, 6.23], [-38.57, 7.13], [-40.81, 7.46], [-43.5, 7.74], [-46.5, 7.92], [-50.47, 8.01], [-53.33, 7.88], [-55.99, 7.6], [-57.28, 7.44], [-57.78, 7.26], [-58.2, 6.95]],
  'africa-suriname': [[-26.53, 5.17], [-27.87, 5.24], [-30.79, 5.48], [-33.2, 5.77], [-38.42, 6.57], [-40.65, 6.87], [-42.88, 7.07], [-45.72, 7.22], [-48.93, 7.25], [-51.38, 7.08], [-53.21, 6.79], [-53.86, 6.64], [-54.4, 6.47], [-55.2, 6.1]],
  'africa-cayenne': [[-26.55, 4.58], [-27.87, 4.66], [-30.79, 4.88], [-33.01, 5.12], [-38.06, 5.81], [-40.09, 6.05], [-41.82, 6.19], [-44.28, 6.29], [-47.05, 6.27], [-49, 6.1], [-50.5, 5.72], [-51.8, 5.22], [-52.28, 5]],
};
/** The pairs each serves. */
const SERVES: Record<string, string> = {
  'saint_domingue>france': 'saint_domingue-france', 'jamaica>england': 'jamaica-britain-windward', 'cuba>spain': 'cuba-spain', 'tortola>england': 'tortola-britain',
  'st_croix>denmark': 'st_croix-denmark', 'danish_west_indies>denmark': 'st_croix-denmark', 'st_eustatius>netherlands': 'st_eustatius-netherlands', 'st_kitts>england': 'st_kitts-britain',
  'antigua>england': 'antigua-britain', 'montserrat_nevis>england': 'montserrat_nevis-britain', 'grenada>england': 'grenada-britain', 'dominica>england': 'dominica-atlantic',
  'st_vincent>england': 'st_vincent-atlantic', 'tobago>england': 'tobago-atlantic', 'tobago>france': 'tobago-atlantic', 'barbados>england': 'barbados-britain',
  'essequibo>netherlands': 'essequibo_demerara-netherlands', 'demerara>netherlands': 'essequibo_demerara-netherlands', 'guianas>netherlands': 'essequibo_demerara-netherlands',
  'suriname>netherlands': 'suriname-netherlands', 'dutch_guianas>netherlands': 'suriname-netherlands',
  'africa>st_croix': 'africa-danish_west_indies', 'africa>dutch_antilles': 'africa-curacao', 'africa>dutch_caribbean': 'africa-curacao', 'africa>tobago': 'africa-trinidad_tobago',
  'africa>british_guiana': 'africa-demerara', 'africa>essequibo': 'africa-demerara', 'africa>guianas': 'africa-demerara', 'africa>dutch_guianas': 'africa-suriname', 'africa>french_guiana': 'africa-cayenne',
};

const key = (from: string, to: string) => `${from}>${to}`;
const handMade = (from: string, to: string): LonLat[] | undefined => DRAWN[SERVES[key(from, to)] ?? `${from}-${to}`];

const apart = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const onMap = ([lon, lat]: readonly [number, number, ...number[]]): Point => project(lon, lat);

/** Every point's neighbours. */
const near = new Map<string, Set<string>>();
function join(a: string, b: string): void {
  for (const [p, q] of [[a, b], [b, a]] as const) near.set(p, (near.get(p) ?? new Set()).add(q));
}
for (const chain of CHAINS) chain.split(' ').forEach((id, i, all) => { if (i) join(all[i - 1]!, id); });
for (const water of OPEN) for (const a of water.split(' ')) for (const b of water.split(' ')) if (a !== b) join(a, b);

/** The shortest way over the net, with both ends. `beside` are the points that `to` lies next to, if it is not on the net itself. */
function shortest(from: string, to: string, at: (id: string) => Point, beside?: ReadonlySet<string>): string[] {
  const far = new Map([[from, 0]]);
  const before = new Map<string, string>();
  const open = new Set([from]);
  while (open.size) {
    const here = [...open].reduce((a, b) => (far.get(b)! < far.get(a)! ? b : a));
    if (here === to) break;
    open.delete(here);
    if (here !== from && (here in PORTS || GROUPS.includes(here))) continue; // a port is no thoroughfare
    for (const next of beside?.has(here) ? [...near.get(here) ?? [], to] : near.get(here) ?? []) {
      const long = far.get(here)! + apart(at(here), at(next));
      if (long < (far.get(next) ?? Infinity)) { far.set(next, long); before.set(next, here); open.add(next); }
    }
  }
  const way = [to];
  while (way[0] !== from) {
    const last = before.get(way[0]!);
    if (!last) throw new Error(`no sea way from ${from} to ${to}`);
    way.unshift(last);
  }
  return way;
}

/** Clear water round any point, as far as the net knows: never more than there is. */
const waters = Object.values(SEA).map(([lon, lat, clear]) => ({ at: onMap([lon, lat]), clear: clear / 100 }));
const clearAt = (p: Point) => waters.reduce((most, water) => Math.max(most, water.clear - apart(water.at, p)), 0);

/** Share of the clear water in which the batten may move. The rest is for keeping to one side. */
const PLAY = 0.5;

/** Lay a batten through a chain of points. It bends as little as it can, inside the clear water round each. */
function bend(pins: Point[], clear: number[]): Point[] {
  const home: Point[] = [pins[0]!];
  const room = [0];
  const legs = pins.slice(1).map((p, i) => Math.max(1, Math.min(8, Math.round(apart(pins[i]!, p) / (0.2 + 0.3 * Math.min(9, clear[i]! + clear[i + 1]!))))));
  const thin = Math.min(1, 44 / legs.reduce((a, b) => a + b));
  legs.forEach((leg, i) => {
    const parts = Math.max(1, Math.round(leg * thin));
    const [a, b] = [pins[i]!, pins[i + 1]!];
    for (let k = 1; k <= parts; k += 1) {
      const t = k / parts;
      home.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      room.push(clear[i]! + (clear[i + 1]! - clear[i]!) * t);
    }
  });
  // Clear water between two points at sea is known only as far as their own reaches. Beyond it, trust the straight line, and little more.
  home.forEach((p, i) => { room[i] = Math.max(clearAt(p), Math.min(0.03, room[i]!)); });
  const line = home.map((p): Point => [...p]);
  const last = line.length - 1;
  // Bends shorter than this many map units are rounded off: long, easy curves at sea and quick ones between islands.
  const stiff = room.map((r) => 0.8 + 1.5 * Math.min(4, r));
  room[0] = room[last] = 0;
  const gap = line.slice(1).map((p, i) => Math.max(1e-3, apart(line[i]!, p)));
  // Where a point comes to rest is a mean of the two points before it and the two after, each with its own share, worked out here.
  // The bend at a point is a times the point before, less (a + c) times itself, plus c times the point after.
  const bends = gap.slice(1).map((h, i) => { const g = gap[i]!; return { a: 2 / (g * (g + h)), c: 2 / (h * (g + h)), weight: (g + h) / 2 }; });
  const shares = line.map((_, i) => {
    const share = [0, 0, 0, 0, 0];
    if (i === 0 || i === last) return share;
    const add = (at: number, by: number) => { share[at] = share[at]! + by; };
    for (const near of [-1, 0, 1]) {
      const bent = bends[i + near - 1];
      if (!bent) continue;
      const parts = [bent.a, -(bent.a + bent.c), bent.c];
      const mine = bent.weight * parts[1 - near]!;
      parts.forEach((part, k) => add(1 + near + k, k === 1 - near ? 0 : -mine * part));
      add(2, mine * parts[1 - near]!);
    }
    for (const side of [0, 1]) { const pull = 1 / (gap[i - 1 + side]! * stiff[i]! ** 2); add(1 + 2 * side, pull); add(2, pull); }
    return share.map((v, k) => (k === 2 ? 0 : v / share[2]!));
  });
  for (let sweep = 0; sweep < 500; sweep += 1) {
    for (let i = 1; i < last; i += 1) {
      const [from, share] = [home[i]!, shares[i]!];
      let [x, y] = [-from[0], -from[1]];
      for (let k = 0; k < 5; k += 1) { const p = line[i + k - 2]; if (p) { x += share[k]! * p[0]; y += share[k]! * p[1]; } }
      const most = Math.min(1, room[i]! * PLAY / (Math.hypot(x, y) || 1));
      line[i] = [from[0] + x * most, from[1] + y * most];
    }
  }
  return line;
}

/** Move a line to its right by `by` map units, or as far as the water allows, and not at all at its two ports. */
function aside(line: Point[], by: number): Point[] {
  if (!by) return line;
  const run = [0];
  for (let i = 1; i < line.length; i += 1) run.push(run[i - 1]! + apart(line[i - 1]!, line[i]!));
  const long = run.at(-1)!;
  let most = line.map((p, i) => Math.min(Math.abs(by), clearAt(p) * 0.6, run[i]! * 0.25, (long - run[i]!) * 0.25));
  for (let pass = 0; pass < 8; pass += 1) most = most.map((v, i) => Math.min(v, ((most[i - 1] ?? v) + v + (most[i + 1] ?? v)) / 3));
  return line.map(([x, y], i) => {
    const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
    const way = apart(a, b) || 1;
    const v = most[i]! * Math.sign(by) / way;
    return [x + (b[1] - a[1]) * v, y - (b[0] - a[0]) * v];
  });
}

/** Where a way between Africa and a point on this side crosses the map's edge. */
function gate(region: string, [lon, lat]: LonLat): Point {
  const from = AFRICA[region]!;
  const at = from + (lat - from) * (26.2 - 17) / (-lon - 17);
  return [EDGE, project(MIDDLE, at)[1]];
}

/** Map units by which a way keeps to the right of the middle of its water, and the step from one African region's way to the next. */
const RIGHT = 0.1;
const STEP = 0.022;
/** Ways that share a lane sit beside one another in it, this far apart, by the order of their places. */
const [SEATS, SEAT] = [6, 0.09];
const ORDER = [...Object.keys(PORT_OF), ...Object.keys(PORTS), ...GROUPS];

/** The port of a place, or the group or part of Africa that it stands for. */
function portOf(id: string, places: readonly Spot[]): string {
  if (id in AFRICA) return id;
  const known = PORT_OF[id] ?? id;
  if (known in PORTS || GROUPS.includes(known) || known in AFRICA) return known;
  const spot = places.find((p) => p.id === id);
  if (!spot) throw new Error(`no such place: ${id}`);
  const here = onMap([spot.lon, spot.lat]);
  return Object.keys(PORTS).reduce((a, b) => (apart(onMap(PORTS[b]!), here) < apart(onMap(PORTS[a]!), here) ? b : a));
}

function draw(from: string, to: string, places: readonly Spot[], offset: number): Point[] {
  const place = (id: string) => places.find((p) => p.id === id);
  const [start, end] = PORTS_OF_PAIR[key(from, to)] ?? PORTS_OF_PAIR[key(to, from)]?.toReversed() as [string, string] | undefined ?? [portOf(from, places), portOf(to, places)];
  if (start === end) throw new Error(`${from} and ${to} share one port`);

  const region = REGIONS.indexOf(start);
  // Regions further north lie further north all the way over, so that no two cross.
  const side = offset + (region < 0 ? 0 : (3.5 - region) * STEP);
  const hand = handMade(start in AFRICA ? 'africa' : from, to);
  if (hand) {
    const line = hand.map(onMap);
    if (region < 0) return aside(line, side);
    // The hand-made way from Africa, swung over the open ocean until it comes from this region. Among the islands it stays as it is.
    const move = gate(start, hand.at(-1)!)[1] - line[0]![1];
    const shore = Math.max(ISLANDS, line.at(-1)![0] + 2);
    return aside(line.map(([x, y]): Point => [x, y + move * Math.max(0, (x - shore) / (EDGE - shore)) ** 1.6]), side);
  }
  const back = handMade(to, from);
  if (back) return aside(back.map(onMap).reverse(), RIGHT * 2 + side);

  // One line serves both directions, so work it out in one order only.
  const turned = start > end;
  const [a, b] = turned ? [end, start] : [start, end];
  const spot = (id: string): LonLat => {
    const group = GROUPS.includes(id) ? place(id) : undefined;
    if (group) return [group.lon, group.lat];
    const known = PORTS[id] ?? SEA[id];
    if (!known) throw new Error(`no such place: ${id}`);
    return [known[0], known[1]];
  };
  const points = new Map<string, Point>([['sea_gate', [Infinity, 0]]]);
  const at = (id: string) => { const known = points.get(id) ?? onMap(spot(id)); points.set(id, known); return known; };
  const beyond = (id: string) => id in AFRICA || EUROPE.has(id);
  const ocean = [a, b].find((id) => id in AFRICA && !beyond(id === a ? b : a));
  let way: string[];
  if (ocean) {
    const other = ocean === a ? b : a;
    // All of Africa takes one way over, whichever region it starts from.
    points.set('sea_gate', gate('africa', spot(other)));
    way = shortest('sea_gate', other, at);
    points.set('sea_gate', gate(ocean, spot(other)));
    if (ocean === b) way.reverse();
  } else {
    way = shortest(a, b, at);
    // Stop at the map's edge, unless the whole way lies beyond it.
    const door = way.findIndex((id) => id.startsWith('gate_'));
    if (door >= 0 && beyond(a) !== beyond(b)) way = beyond(b) ? way.slice(0, door + 1) : way.slice(way.findLastIndex((id) => id.startsWith('gate_')));
  }
  const line = bend(way.map(at), way.map((id) => (SEA[id]?.[2] ?? 0) / 100));
  const seat = (ORDER.indexOf(from) + ORDER.indexOf(to) + 2) % SEATS;
  return aside(turned ? line.reverse() : line, RIGHT + (region < 0 ? seat * SEAT : 0) + side);
}

const kept = new WeakMap<readonly Spot[], Map<string, LonLat[]>>();

/**
 * The points of a way from one place to another, in the order of travel, for a curve to be laid through. The same pair always gives the
 * same way. `from` and `to` are ids of places, African regions, or the slave trade's landing places. `offset` moves a way to its right,
 * in kilometres, where the water allows, to part it from another that shares its lane. An unknown place, or two places with one port, is
 * an error: tests/unit/lanes.test.ts finds it as soon as such a pair is in the data.
 */
export function lane(from: string, to: string, places: readonly Spot[], offset = 0): LonLat[] {
  const known = kept.get(places) ?? new Map<string, LonLat[]>();
  kept.set(places, known);
  const name = `${from}>${to}>${offset}`;
  let way = known.get(name);
  if (!way) {
    way = OTHER_WAYS[key(from, to)] ?? OTHER_WAYS[key(to, from)]?.toReversed() ?? (offset ? undefined : handMade(from, to))
      ?? draw(from, to, places, offset / 100).map((p) => unproject(...p)!.map((v) => Math.round(v * 1000) / 1000) as LonLat);
    known.set(name, way);
  }
  return way.map(([lon, lat]) => [lon, lat]);
}

/**
 * The way between the port of a place and a point in open water, in the direction from the point. A number that a record gives for several
 * islands together has no port of its own: its line sets out from such a point, and thin lines lead there from each of the islands.
 */
export function laneFrom(sea: LonLat, to: string, places: readonly Spot[]): LonLat[] {
  const port = portOf(to, places), here = onMap(sea);
  // It is reached from every point in whose clear water it lies, or else from the nearest.
  const all = Object.entries(SEA).map(([id, [lon, lat, clear]]) => ({ id, over: apart(onMap([lon, lat]), here) - clear / 100 })).sort((a, b) => a.over - b.over);
  const beside = new Set(all.filter(({ over }, i) => i === 0 || over < 0).map(({ id }) => id));
  // The points that only stand for a group, or for Africa, are no water to sail through.
  const at = (id: string): Point => { const known = PORTS[id] ?? SEA[id]; return id === 'here' ? here : known ? onMap([known[0], known[1]]) : [Infinity, 0]; };
  let way = shortest(port, 'here', at, beside);
  // Europe lies beyond the map: stop at its edge.
  if (EUROPE.has(port)) way = way.slice(Math.max(0, way.findLastIndex((id) => id.startsWith('gate_'))));
  return bend(way.map(at), way.map((id) => (SEA[id]?.[2] ?? 0) / 100)).reverse().map((p) => unproject(...p)!.map((v) => Math.round(v * 1000) / 1000) as LonLat);
}
