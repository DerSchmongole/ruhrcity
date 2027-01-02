// Einstiegspunkt: laedt Kernsysteme, installiert die Domaenenmodule in der
// bisherigen Ausfuehrungsreihenfolge und stellt die Debug-Schnittstelle bereit.
import './game/boot.js'
import { $ } from './ui/dom.js'
import { rnd, pick } from './core/rng.js'
import {
  T, PI, V, clamp, canvas, scene, camera, renderer, realTex, realTexInfo, realSource,
  REAL_CREDIT, resize, group, cube, ball, tube, leaf, mats, mesh, box, oval, cyl,
} from './render/core.js'
import { createGameContext, exposeGlobals } from './game/context.js'
import { install as installWorldBase } from './game/world-base.js'
import { install as installWorldGround } from './game/world-ground.js'
import { install as installWorldShops } from './game/world-shops.js'
import { install as installWorldLandmarks } from './game/world-landmarks.js'
import { install as installVehicles } from './game/vehicles.js'
import { install as installWorldProps } from './game/world-props.js'
import { install as installNavigation } from './game/navigation.js'
import { install as installTrafficNetwork } from './game/traffic-network.js'
import { install as installPeople } from './game/people.js'
import { install as installPlayer } from './game/player.js'
import { install as installAudioSfx } from './game/audio-sfx.js'
import { install as installRunOverBlood } from './game/run-over-blood.js'
import { install as installPoliceCore } from './game/police-core.js'
import { install as installTrafficAi } from './game/traffic-ai.js'
import { install as installPoliceAi } from './game/police-ai.js'
import { install as installPoliceTick } from './game/police-tick.js'
import { install as installMpLobby } from './game/mp-lobby.js'
import { install as installMpSync } from './game/mp-sync.js'
import { install as installWorldEffects } from './game/world-effects.js'
import { install as installVehicleDamage } from './game/vehicle-damage.js'
import { install as installNpcInjury } from './game/npc-injury.js'
import { install as installNpcs } from './game/npcs.js'
import { install as installMissions } from './game/missions.js'
import { install as installMissionsUi } from './game/missions-ui.js'
import { install as installSession } from './game/session.js'
import { install as installInput } from './game/input.js'
import { install as installWeapons } from './game/weapons.js'
import { install as installMapPings } from './game/map-pings.js'
import { install as installTank } from './game/tank.js'
import { install as installTick } from './game/tick.js'
import { install as installPresentation } from './game/presentation.js'
import { install as installLifecycle } from './game/lifecycle.js'

const ctx = createGameContext()
const modules = [
  installWorldBase, installWorldGround, installWorldShops, installWorldLandmarks,
  installVehicles, installWorldProps, installNavigation, installTrafficNetwork,
  installPeople, installPlayer, installAudioSfx, installRunOverBlood,
  installPoliceCore, installTrafficAi, installPoliceAi, installPoliceTick,
  installMpLobby, installMpSync, installWorldEffects, installVehicleDamage,
  installNpcInjury, installNpcs, installMissions, installMissionsUi,
  installSession, installInput, installWeapons, installMapPings,
  installTank, installTick, installPresentation, installLifecycle,
]
for (const install of modules) install(ctx)

exposeGlobals(ctx, {
  $, rnd, pick, T, PI, V, clamp, canvas, scene, camera, renderer, realTex, realTexInfo, realSource,
  REAL_CREDIT, resize, group, cube, ball, tube, leaf, mats, mesh, box, oval, cyl,
})
