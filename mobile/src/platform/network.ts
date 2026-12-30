import { addNetworkStateListener } from 'expo-network';
import { PlainEvent } from './events';
import { networkWatch } from './networkWatch';

/** `online` and `offline` of a page, told by iOS: the syncing goes on the moment the network is back, not with its next try. */
addNetworkStateListener(networkWatch((type) => globalThis.dispatchEvent(new PlainEvent(type) as unknown as Event)));
