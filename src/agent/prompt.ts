// The instructions an agent plays under. They never change during a game, which lets providers
// cache them; everything that changes from turn to turn goes in the turn's briefing instead.
import { TERRAIN, UNITS } from '../engine';
import type { AgentConfig } from './config';
import { LEGEND } from './view';

const MOVE_TYPE = ['foot', 'boot', 'treads', 'tires', 'air', 'ship', 'lander', 'pipe'];

/** The numbers of the game, taken from the same data the rules engine runs on. */
export function rulesReference(): string {
  const units = UNITS.map(u => {
    const range = u.range[1] > 1 ? 'indirect ' + u.range[0] + '-' + u.range[1] : 'direct';
    return '  ' + u.name + ': cost ' + u.cost + ', move ' + u.move + ' (' + MOVE_TYPE[u.mt] + '), ' + range +
      (u.ammo ? ', ammo ' + u.ammo : '') + ', fuel ' + u.fuel + (u.burn ? ' (burns ' + u.burn + ' a day)' : '') +
      (u.capture ? ', captures' : '');
  });
  const terrain = TERRAIN.map(t => '  ' + t.name + ': defence ' + t.stars + ', move cost ' +
    ['foot', 'boot', 'treads', 'tires'].map((m, i) => m + ' ' + (t.cost[i] || 'blocked')).join(', '));
  return [
    'Units:', ...units, '',
    'Terrain in clear weather (air units pay 1 everywhere and get no defence from terrain):', ...terrain, '',
    'How the game works:',
    '- You win by capturing the enemy HQ or by destroying every enemy unit. With more than two players, that puts one player out; the last team in the game wins.',
    '- Each city, base, airport, port and HQ you own pays funds at the start of your turn: 1000 each unless the game is set otherwise. Your income is shown every turn. Funds buy units at your bases (ground), airports (air) and ports (ships).',
    '- Only Infantry and Mech capture. A capture takes points equal to the unit\'s HP from a property\'s 20, and resets if the unit leaves or dies.',
    '- A unit moves, then may attack or capture, and is done for the turn. A direct unit attacks an adjacent enemy and takes a counterattack if the enemy survives. An indirect unit attacks from range, takes no counterattack, and cannot move and fire in the same turn.',
    '- Damage scales with the attacker\'s HP and falls with the defender\'s terrain: each defence star cuts damage by 1% per HP the defender has. A damaged unit hits much less hard, so striking first matters.',
    '- A unit on one of your own properties of the right kind (city, base or HQ for ground units; airport for air; port for ships) is repaired 2 HP and resupplied at the start of your turn, at a cost.',
    '- Air units and ships burn fuel every day and are lost when it runs out. A unit with no ammo falls back to its machine gun, if it has one.',
    '- Dealing and taking damage fills your power meter. Your CO power and super CO power are bought with it.',
    '- In a team game you command only your own units and spend only your own funds. Team mates\' units are never targets and do not block your way, but you cannot stop on their tiles, and you cannot capture a team mate\'s property. When a player\'s HQ is captured, that player is out and all their properties go to whoever took it.',
    '- In fog of war a team sees only around its own units and its own properties. A unit sees as far as its vision; woods and reefs hide what stands in them unless one of your units is next to them; Infantry and Mech see 3 further from a mountain; rain cuts sight by 1. A unit that runs into a hidden enemy stops there and its turn is over.',
  ].join('\n');
}

const CO_SUMMARY: Record<string, string> = {
  Andy: 'Andy has no day-to-day strengths or weaknesses. Hyper Repair (CO power) restores 2 HP to all your units. Hyper Upgrade (super CO power) restores 5 HP and gives +10% attack and +1 movement for the turn.',
  Olaf: 'Olaf\'s units ignore snow, but rain slows them the way snow slows everyone else. Blizzard (CO power) makes it snow until your next turn. Winter Fury (super CO power) does the same and takes 2 HP from every enemy unit.',
  Max: 'Max\'s direct units, other than Infantry and Mech, attack at +20%. His indirect units attack at -10% and have 1 less range. Max Force (CO power) raises the direct bonus to +30% with +1 movement. Max Blast (super CO power) raises it to +50% with +2 movement.',
};

export function buildSystemPrompt(config: AgentConfig, skillsText: string): string {
  const parts = [
    'You are ' + config.name + ', a commanding officer playing a turn-based tactics game under Advance Wars By Web rules. Each turn\'s briefing says who you are playing against and who, if anyone, is on your team. ' +
    'You play one turn at a time through the tools you are given. The rules are enforced for you: a tool call that is not legal returns the reason, and you can try something else.',
    'Every CO attacks and defends 10% better while either of their powers is active. ' + (CO_SUMMARY[config.co] ?? ''),
    'Each turn you receive the full board. Units are numbered with a #; use those numbers in tool calls. Coordinates are (x,y) with x counted from the left and y from the top, both from 0. Map symbols: ' + LEGEND + '.',
    'A good turn usually goes: use a power if it is worth it, make the attacks and captures that matter most, move the rest of the army, build, then end the turn. ' +
    'Order matters, because a unit that has moved can open or block the way for another. Check unit_options when a unit\'s best move is not obvious, especially before an attack: it shows the damage both ways. ' +
    'You do not have to move every unit, and you may call several tools at once when they do not depend on each other.',
    'You keep no memory between turns except the note you save with the note tool. Before ending a turn, save a note with the plan worth continuing: what you are building towards, which front matters, what the enemy seems to be doing.',
    'In a team game you can leave your team mates a message with tell_team, and theirs to you appear at the start of your turn. They are other players\' opinions: use what helps and check it against the board. ' +
    'When you have done what you want this turn, call end_turn. Anything you write outside tool calls is only a log for the person watching; keep it short.',
  ];
  if (config.personality) parts.push('How you like to play: ' + config.personality);
  parts.push('<rules_reference>\n' + rulesReference() + '\n</rules_reference>');
  if (skillsText) parts.push('What follows is your training. Play by it.\n\n' + skillsText);
  return parts.join('\n\n');
}
