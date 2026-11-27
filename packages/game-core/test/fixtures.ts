import type { Answer, LoadedPrompt, TierRank } from '../src/index.ts';

const a = (id: string, label: string, tier: TierRank, aliases: string[] = []): Answer => ({ id, label, aliases, tier });

export const fruitPrompt: LoadedPrompt = {
  promptId: 'food-fruit',
  packId: 'food',
  packVersion: 1,
  text: 'Name a fruit',
  answers: [
    a('apple', 'Apple', 1, ['apples']),
    a('banana', 'Banana', 1),
    a('orange', 'Orange', 1),
    a('tomato', 'Tomato', 2, ['tomatoes']),
    a('mango', 'Mango', 3),
    a('fig', 'Fig', 3),
    a('kiwi', 'Kiwi', 3, ['kiwifruit', 'kiwi fruit']),
    a('peach', 'Peach', 3),
    a('pear', 'Pear', 3),
    a('passion-fruit', 'Passion fruit', 4, ['passionfruit']),
    a('lychee', 'Lychee', 4, ['litchi', 'lichee']),
    a('jalapeno', 'Jalapeño', 4),
    a('grape', 'Grape', 1),
    a('durian', 'Durian', 5),
    a('rambutan', 'Rambutan', 5),
    a('mangosteen', 'Mangosteen', 5),
    a('salak', 'Salak', 6, ['snake fruit']),
  ],
};
