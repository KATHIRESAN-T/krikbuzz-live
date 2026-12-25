const TEAM_THEMES = {
  IND: {
    primary: '#1E6BFF',
    bright: '#6BA2FF',
    soft: 'rgba(30, 107, 255, 0.16)',
    border: 'rgba(30, 107, 255, 0.42)',
    ink: '#FFFFFF',
    label: 'India',
  },
  AUS: {
    primary: '#D99A07',
    bright: '#F8C63D',
    soft: 'rgba(217, 154, 7, 0.16)',
    border: 'rgba(248, 198, 61, 0.42)',
    ink: '#120E02',
    label: 'Australia',
  },
  CSK: {
    primary: '#E6B400',
    bright: '#FDE047',
    soft: 'rgba(230, 180, 0, 0.16)',
    border: 'rgba(253, 224, 71, 0.45)',
    ink: '#141002',
    label: 'Chennai Super Kings',
  },
  MI: {
    primary: '#0077D6',
    bright: '#59B4FF',
    soft: 'rgba(0, 119, 214, 0.18)',
    border: 'rgba(89, 180, 255, 0.42)',
    ink: '#FFFFFF',
    label: 'Mumbai Indians',
  },
};

const DEFAULT_THEME = {
  primary: '#2563EB',
  bright: '#60A5FA',
  soft: 'rgba(37, 99, 235, 0.15)',
  border: 'rgba(96, 165, 250, 0.36)',
  ink: '#FFFFFF',
  label: 'Live Match',
};

export function getTeamTheme(shortCode) {
  return TEAM_THEMES[String(shortCode || '').toUpperCase()] || DEFAULT_THEME;
}

export function getThemeVars(shortCode) {
  const t = getTeamTheme(shortCode);
  return {
    '--team': t.primary,
    '--team-bright': t.bright,
    '--team-soft': t.soft,
    '--team-border': t.border,
    '--team-ink': t.ink,
  };
}
