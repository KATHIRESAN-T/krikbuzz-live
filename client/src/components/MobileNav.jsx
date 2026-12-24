import { BarChart3, MessageSquare, Radio, Shield, Sparkles, Target } from 'lucide-react';

export const TAB_ITEMS = [
  { id: 'commentary', label: 'Live Feed', icon: Radio },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
  { id: 'scorecard', label: 'Scorecard', icon: BarChart3 },
];

export function MobileNav({ activeTab, onChangeTab, isAdmin }) {
  const items = isAdmin ? [...TAB_ITEMS, { id: 'admin', label: 'Admin', icon: Shield }] : TAB_ITEMS;
  return (
    <nav className="mobile-nav" aria-label="Primary sections">
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav-btn ${active ? 'active' : ''}`}
            onClick={() => onChangeTab(item.id)}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
