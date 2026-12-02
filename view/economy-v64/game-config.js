(function () {
 'use strict';
 const config = window.ECON_CONFIG;
 const key = 'khoi-nghiep-simulator-config-v1';
 const fields = [
  'gameDayRealMinutes','phaseRealSeconds','npcNames','npcCapitalsBD','npcInitialLoansBD',
  'startMode','startingPopulation','gameSeed','landBaseVNDPerM2ByLevel','landScarcityStartPercent',
  'landLocalScarcityRadius','landLocalScarcityMaxPremiumRatio',
  'botInitialLandBudgetRatio','botInitialLandMaxPlots','botLandInvestmentChancePerReview',
  'botLandMaxPlotsPerReview','botVacantShareBuildPriority','botVacantShareStopBuying',
  'botDevelopmentMaxBuildsPerReview','bankMonthlyInterestRatio','bankUnsecuredMonthlyInterestRatio',
  'governmentUpgradeEveryGameDays','consumerBudgetBDPerResidentPerGameDay'
 ];
 function apply(settings) {
  if (settings) {
   for (const field of fields) {
    if (settings[field] != null) config[field] = settings[field];
   }
   for (const sector of config.sectors) {
    const demand = settings.sectorDemand?.[sector.id];
    if (Number.isFinite(demand)) sector.dailyOrdersPerResident = demand;
   }
  }
  // Online calendar is fixed. Old localStorage values must not reintroduce a 60-phase day.
  config.phaseRealSeconds = 15;
  config.gameDayRealMinutes = 240;
  config.phasesPerGameDay = 960;
  config.gameHoursPerDay = 4;
  config.populationGrowthDivisor = 6;
  for (const sector of config.sectors) sector.demandPctPerPhase = (sector.dailyOrdersPerResident || 0) / config.phasesPerGameDay;
 }
 const storage = () => window.wmPlayStorage ?? window.localStorage;
 let saved;
 try { saved = window.WM_CLOUD_DRAFT||window.WM_CLOUD_GAME ? null : JSON.parse(storage().getItem(key)); } catch { saved = null; }
 apply(saved);
 window.publishGameSimulatorConfig = options => {
  const next = Object.fromEntries(fields.map(field => [field,config[field]]));
  Object.assign(next, {
   npcNames:options.npcNames,npcCapitalsBD:options.npcCapitalsBD,npcInitialLoansBD:options.npcInitialLoansBD,
   startMode:options.startMode,startingPopulation:options.population,gameSeed:options.seed,
   sectorDemand:Object.fromEntries(config.sectors.map(sector=>[sector.id,sector.dailyOrdersPerResident]))
  });
  if(window.WM_CLOUD_DRAFT){
   const before=JSON.parse(JSON.stringify(config));
   apply(next);
   const economy=JSON.parse(JSON.stringify(config));
   return window.wmSaveSimulatorDraft(economy).catch(error=>{
    Object.assign(config,before);
    throw error;
   });
  }
  storage().setItem(key,JSON.stringify(next));
 };
})();
