// Test data only. Delegates all FIT serialization to Garmin's SDK.
import { Encoder, Profile } from '@garmin/fitsdk';
import { writeFileSync } from 'node:fs';
const encoder = new Encoder();
const start = new Date('2020-01-01T00:00:00Z');
const end = new Date(+start + 2000);
encoder.onMesg(Profile.MesgNum.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: start });
encoder.onMesg(Profile.MesgNum.EVENT, { timestamp: start, event: 'timer', eventType: 'start' });
for (let i = 0; i < 3; i++) encoder.onMesg(Profile.MesgNum.RECORD, { timestamp: new Date(+start + i * 1000), power: 100 + i, cadence: 80, heartRate: 120, distance: i * 5, speed: 5 });
encoder.onMesg(Profile.MesgNum.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll' });
const summary = { timestamp: end, startTime: start, totalElapsedTime: 2, totalTimerTime: 2, totalDistance: 10, sport: 'cycling', subSport: 'indoorCycling' };
encoder.onMesg(Profile.MesgNum.LAP, { ...summary, messageIndex: 0 });
encoder.onMesg(Profile.MesgNum.SESSION, { ...summary, firstLapIndex: 0, numLaps: 1 });
encoder.onMesg(Profile.MesgNum.ACTIVITY, { timestamp: end, totalTimerTime: 2, numSessions: 1, type: 'manual', event: 'activity', eventType: 'stop' });
writeFileSync(new URL('./synthetic.fit', import.meta.url), encoder.close());
