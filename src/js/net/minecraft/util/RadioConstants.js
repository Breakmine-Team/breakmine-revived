// Radio tuning is synced through the server so radios are audible to players
// around them. A packet carries the source kind (a placed block or a portable
// radio carried by a player) and the station id.
export const RADIO_STATE_PACKET_ID = 0x4B;   // server -> client
export const RADIO_UPDATE_PACKET_ID = 0x10;  // client -> server

export const RADIO_SOURCE_PORTABLE = 0;
export const RADIO_SOURCE_BLOCK = 1;

export const RADIO_MAX_STATION_LENGTH = 64;
