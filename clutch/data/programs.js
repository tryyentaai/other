// Clutch — rewards programs (LEDGER).
// cpp = cents per point/mile. cashCpp = what an ordinary person gets redeeming the easy way
// (statement credit / cash / simple award). travelCpp = conservative mainstream value for travel or
// transfers, taken from the conservative end of published valuations (NerdWallet, Nov 2026 estimates,
// cross-checked against The Points Guy's Nov 2026 valuations, which run higher).
// For cash-back programs rate is a percent and cpp = 1.

export const VALUATIONS_AS_OF = '2026-11';
export const VALUATIONS_SOURCE = 'https://www.nerdwallet.com/travel/learn/airline-miles-and-hotel-points-valuations';

export const PROGRAMS = {
  // ---- Transferable bank points ----
  MR: { name: 'Amex Membership Rewards', short: 'Amex points', unit: 'points', cashCpp: 0.6, travelCpp: 1.3, transferable: true,
    note: 'Statement credit is about 0.6¢ a point; transfers to airline partners are worth more.' },
  UR: { name: 'Chase Ultimate Rewards', short: 'Chase points', unit: 'points', cashCpp: 1.0, travelCpp: 1.5, transferable: true,
    note: 'Cash back is 1¢ a point. Travel/transfer value needs a Sapphire or Ink Preferred card; Freedom-only wallets get 1¢.' },
  TYP: { name: 'Citi ThankYou Points', short: 'Citi points', unit: 'points', cashCpp: 1.0, travelCpp: 1.5, transferable: true,
    note: 'Cash back is 1¢ a point. Full transfer value needs a Strata Premier or Strata Elite.' },
  C1: { name: 'Capital One Miles', short: 'Capital One miles', unit: 'miles', cashCpp: 1.0, travelCpp: 1.3, transferable: true,
    note: '1¢ a mile when you use them to cover a travel purchase; plain cash-out is only 0.5¢.' },
  BILT: { name: 'Bilt Points', short: 'Bilt points', unit: 'points', cashCpp: 0.55, travelCpp: 1.6, transferable: true,
    note: 'Best value is transferring to airline and hotel partners; statement credit is low.' },
  WF: { name: 'Wells Fargo Rewards', short: 'Wells Fargo points', unit: 'points', cashCpp: 1.0, travelCpp: 1.2, transferable: true,
    note: '1¢ a point as cash; Autograph cards can transfer to airline/hotel partners.' },
  // ---- Fixed-value bank points ----
  BOA: { name: 'Bank of America Points', short: 'BofA points', unit: 'points', cashCpp: 1.0, travelCpp: 1.0,
    note: '1¢ a point for cash or travel. BofA Rewards members get a 10%–75% earning boost.' },
  USB: { name: 'U.S. Bank Altitude Points', short: 'U.S. Bank points', unit: 'points', cashCpp: 1.0, travelCpp: 1.0,
    note: '1¢ a point for cash back or travel.' },
  TRUIST: { name: 'Truist Rewards', short: 'Truist points', unit: 'points', cashCpp: 1.0, travelCpp: 1.0,
    boost: { min: 0.10, max: 0.50, how: 'Deposit rewards into an eligible Truist checking, savings or money market account' },
    note: 'Redeem for a deposit, statement credit, check, gift cards or travel. Depositing into a Truist account adds a 10% Loyalty Cash Bonus (up to 50% with higher balances). Rewards expire after 5 years.' },
  TRUIST_CASH: { name: 'Truist cash back', short: 'cash back', unit: '%', cashCpp: 1.0, travelCpp: 1.0,
    boost: { min: 0.10, max: 0.50, how: 'Deposit rewards into an eligible Truist checking, savings or money market account' },
    note: 'Cash back from Truist Enjoy Cash. Depositing into a Truist account adds a 10%–50% Loyalty Cash Bonus.' },
  DISCOVER: { name: 'Discover Cashback Bonus', short: 'cash back', unit: '%', cashCpp: 1.0, travelCpp: 1.0,
    note: 'Discover matches all cash back (or miles) earned in your first year. Discover accounts are moving to Capital One through 2027; rewards stay the same.' },
  CASH: { name: 'Cash back', short: 'cash back', unit: '%', cashCpp: 1.0, travelCpp: 1.0 },
  AMAZON: { name: 'Amazon Rewards (Chase)', short: 'Amazon cash back', unit: '%', cashCpp: 1.0, travelCpp: 1.0,
    note: 'Points are worth 1¢ each at Amazon checkout or as a statement credit.' },
  TARGET: { name: 'Target Circle Card savings', short: 'Target savings', unit: '%', cashCpp: 1.0, travelCpp: 1.0,
    note: '5% at Target is an instant discount at the register; cash back elsewhere is redeemed as a Target gift card.' },
  DISNEY: { name: 'Disney Rewards Dollars', short: 'Disney Rewards Dollars', unit: '%', cashCpp: 1.0, travelCpp: 1.0,
    note: 'Redeem toward Disney purchases or as an airfare statement credit.' },
  // ---- Hotel programs ----
  HILTON: { name: 'Hilton Honors', short: 'Hilton points', unit: 'points', cashCpp: 0.4, travelCpp: 0.4 },
  MARRIOTT: { name: 'Marriott Bonvoy', short: 'Marriott points', unit: 'points', cashCpp: 0.7, travelCpp: 0.7 },
  HYATT: { name: 'World of Hyatt', short: 'Hyatt points', unit: 'points', cashCpp: 1.5, travelCpp: 1.6 },
  IHG: { name: 'IHG One Rewards', short: 'IHG points', unit: 'points', cashCpp: 0.5, travelCpp: 0.6 },
  // ---- Airline programs ----
  DELTA: { name: 'Delta SkyMiles', short: 'Delta miles', unit: 'miles', cashCpp: 1.0, travelCpp: 1.0,
    note: 'Pay with Miles on delta.com is 1¢ a mile.' },
  UNITED: { name: 'United MileagePlus', short: 'United miles', unit: 'miles', cashCpp: 1.0, travelCpp: 1.2 },
  AA: { name: 'American AAdvantage', short: 'American miles', unit: 'miles', cashCpp: 1.2, travelCpp: 1.5 },
  SOUTHWEST: { name: 'Southwest Rapid Rewards', short: 'Southwest points', unit: 'points', cashCpp: 1.3, travelCpp: 1.3 },
  ALASKA: { name: 'Atmos Rewards (Alaska & Hawaiian)', short: 'Atmos points', unit: 'points', cashCpp: 1.2, travelCpp: 1.4 },
};
