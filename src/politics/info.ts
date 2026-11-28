// Display data: government/succession catalogues, realm names and ruler titles.

import type { InfoEntry } from '../core/api';
import type { GenderLaw, Government, Realm, Sex, SuccessionLaw } from '../core/types';

export const GOVERNMENTS: Record<Government, InfoEntry> = {
  tribal: { id: 'tribal', name: 'Tribal', desc: 'Kin-bands under a chief; rule by strength and custom.', icon: '🏕' },
  chiefdom: { id: 'chiefdom', name: 'Chiefdom', desc: 'A paramount chief ranks above village headmen.', icon: '🪶' },
  nomadic: { id: 'nomadic', name: 'Nomadic Horde', desc: 'Mounted clans following a khan; plunder funds the realm.', icon: '🐎' },
  feudal: { id: 'feudal', name: 'Feudal', desc: 'Land is held from the crown by vassals who owe levies and taxes.', icon: '🏰' },
  despotic: { id: 'despotic', name: 'Despotism', desc: 'Absolute rule through a central bureaucracy and a standing army.', icon: '👑' },
  republic: { id: 'republic', name: 'Republic', desc: 'Magistrates are chosen by the citizens or their elders.', icon: '🏛' },
  merchant_republic: {
    id: 'merchant_republic',
    name: 'Merchant Republic',
    desc: 'Great trading houses elect a doge and govern for profit.',
    icon: '⚖',
  },
  theocracy: { id: 'theocracy', name: 'Theocracy', desc: 'The faith appoints the ruler, who governs in its name.', icon: '🛐' },
};

export const SUCCESSIONS: Record<SuccessionLaw, InfoEntry> = {
  strongest: { id: 'strongest', name: 'Strongest Claimant', desc: 'The most capable claimant seizes rule.', icon: '⚔' },
  primogeniture: { id: 'primogeniture', name: 'Primogeniture', desc: 'The eldest child inherits the whole realm.', icon: '1' },
  ultimogeniture: { id: 'ultimogeniture', name: 'Ultimogeniture', desc: 'The youngest child inherits.', icon: '9' },
  seniority: { id: 'seniority', name: 'Seniority', desc: 'The eldest member of the dynasty rules.', icon: '🕰' },
  partition: { id: 'partition', name: 'Partition', desc: 'The realm is divided among the ruler’s children.', icon: '✂' },
  elective: { id: 'elective', name: 'Elective', desc: 'Vassals and elders elect the next ruler.', icon: '🗳' },
  tanistry: { id: 'tanistry', name: 'Tanistry', desc: 'The kin-group elects a ruler from within the dynasty.', icon: '🍀' },
  theocratic: { id: 'theocratic', name: 'Theocratic', desc: 'The clergy appoint the next ruler.', icon: '📿' },
  open: { id: 'open', name: 'Open Election', desc: 'Any worthy citizen may be chosen; no dynasty.', icon: '🏛' },
};

export function governmentInfo(gov: string): InfoEntry {
  return (
    (GOVERNMENTS as Record<string, InfoEntry>)[gov] ?? { id: gov, name: gov, desc: 'An unknown form of government.', icon: '?' }
  );
}

export function successionInfo(law: string): InfoEntry {
  return (SUCCESSIONS as Record<string, InfoEntry>)[law] ?? { id: law, name: law, desc: 'An unknown succession custom.', icon: '?' };
}

/** Which succession laws are legal for a government (first = default). */
export function lawsFor(gov: Government): SuccessionLaw[] {
  switch (gov) {
    case 'tribal':
    case 'chiefdom':
    case 'nomadic':
      return ['strongest', 'tanistry', 'partition'];
    case 'feudal':
      return ['primogeniture', 'partition', 'seniority', 'ultimogeniture'];
    case 'despotic':
      return ['primogeniture', 'seniority', 'strongest'];
    case 'republic':
    case 'merchant_republic':
      return ['open', 'elective'];
    case 'theocracy':
      return ['theocratic'];
  }
}

export function isHereditary(law: SuccessionLaw): boolean {
  return law === 'primogeniture' || law === 'ultimogeniture' || law === 'seniority' || law === 'partition';
}

export function genderLawOk(g: GenderLaw, sex: Sex): boolean {
  if (g === 'male_only') return sex === 'm';
  if (g === 'female_only') return sex === 'f';
  return true;
}

/** "Kingdom of X" style display name. */
export function realmFullName(r: Realm): string {
  const n = r.name;
  if (!n) return r.landless ? 'Nameless Rebels' : 'Nameless Realm';
  if (r.ext.rebel) return `${n} Rebels`;
  const rank = Math.max(0, Math.min(4, r.rank));
  switch (r.government) {
    case 'nomadic':
      return rank === 0 ? `${n} Horde` : rank <= 3 ? `Khanate of ${n}` : `${n} Khaganate`;
    case 'republic':
      return rank === 0 ? `Commune of ${n}` : rank === 4 ? `${n} Commonwealth` : `Republic of ${n}`;
    case 'merchant_republic':
      return rank === 0 ? `Free City of ${n}` : rank >= 2 ? `Most Serene Republic of ${n}` : `Republic of ${n}`;
    case 'theocracy':
      return rank === 0 ? `${n} Congregation` : rank === 1 ? `Theocracy of ${n}` : `Holy See of ${n}`;
    case 'despotic':
      if (rank === 0) return `${n} Domain`;
      if (rank === 1) return `Beylik of ${n}`;
      return [``, ``, `Emirate of ${n}`, `Kingdom of ${n}`, `${n} Empire`][rank];
    case 'feudal':
      if (rank === 0) return r.id % 2 === 0 ? `Lordship of ${n}` : `County of ${n}`;
      if (rank === 1) return r.id % 2 === 0 ? `Barony of ${n}` : `Earldom of ${n}`;
      if (rank === 2) return r.id % 2 === 0 ? `Principality of ${n}` : `Duchy of ${n}`;
      if (rank === 3) return `Kingdom of ${n}`;
      return `${n} Empire`;
    default: {
      if (rank === 0) return `${n} Tribe`;
      if (rank === 1) return `Chiefdom of ${n}`;
      if (rank === 2) return `Paramount Chiefdom of ${n}`;
      if (rank === 3) return `Kingdom of ${n}`;
      return `${n} Empire`;
    }
  }
}

export function realmRulerTitle(r: Realm, sex: Sex): string {
  const m = sex === 'm';
  const rank = Math.max(0, Math.min(4, r.rank));
  switch (r.government) {
    case 'nomadic':
      if (rank === 0) return m ? 'Chief' : 'Chieftess';
      if (rank === 4) return m ? 'Great Khan' : 'Great Khatun';
      return m ? 'Khan' : 'Khatun';
    case 'republic':
      return rank === 0 ? 'Elder' : 'Consul';
    case 'merchant_republic':
      return rank >= 2 ? 'Doge' : 'Consul';
    case 'theocracy':
      if (rank >= 2) return m ? 'Hierophant' : 'High Priestess';
      return m ? 'High Priest' : 'High Priestess';
    case 'despotic':
      if (rank === 0) return m ? 'Chief' : 'Chieftess';
      if (rank === 1) return m ? 'High Chief' : 'High Chieftess';
      if (rank === 2) return m ? 'Emir' : 'Emira';
      if (rank === 3) return m ? 'King' : 'Queen';
      return m ? 'Emperor' : 'Empress';
    case 'feudal':
      if (rank === 0) return r.id % 2 === 0 ? (m ? 'Lord' : 'Lady') : m ? 'Count' : 'Countess';
      if (rank === 1) return r.id % 2 === 0 ? (m ? 'Baron' : 'Baroness') : m ? 'Earl' : 'Countess';
      if (rank === 2) {
        if (r.id % 2 === 0) return m ? 'Prince' : 'Princess';
        return m ? 'Duke' : 'Duchess';
      }
      if (rank === 3) return m ? 'King' : 'Queen';
      return m ? 'Emperor' : 'Empress';
    default:
      if (rank === 0) return m ? 'Chief' : 'Chieftess';
      if (rank === 1) return m ? 'High Chief' : 'High Chieftess';
      if (rank === 2) return m ? 'Paramount Chief' : 'Paramount Chieftess';
      if (rank === 3) return m ? 'King' : 'Queen';
      return m ? 'Emperor' : 'Empress';
  }
}
