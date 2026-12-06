import { describe, expect, it } from 'vitest';
import { VINTAGE_TOYS_LEGO_FIELDS } from '../client/src/lib/fieldDefinitionsLego';
import {
  VINTAGE_TOYS_ACTION_FIGURE_DOLL_FIELDS,
  VINTAGE_TOYS_BOARD_GAME_PUZZLE_FIELDS,
  VINTAGE_TOYS_COLLECTION_LOT_FIELDS,
  VINTAGE_TOYS_ELECTRONIC_TOY_FIELDS,
  VINTAGE_TOYS_MODEL_KIT_FIELDS,
  VINTAGE_TOYS_PLAYSET_FIELDS,
  VINTAGE_TOYS_PLUSH_STUFFED_TOY_FIELDS,
  VINTAGE_TOYS_VEHICLE_FIELDS,
} from '../client/src/lib/fieldDefinitionsGenerated';
import { ITEM_TYPE_LAYOUTS } from '../client/src/lib/layoutConfigs/itemTypeLayouts';

const vintageToyTypes = [
  ['action_figure', 'vintage_toys_action_figure___doll', VINTAGE_TOYS_ACTION_FIGURE_DOLL_FIELDS],
  ['board_game', 'vintage_toys_board_game___puzzle', VINTAGE_TOYS_BOARD_GAME_PUZZLE_FIELDS],
  ['collection_lot', 'vintage_toys_collection_lot', VINTAGE_TOYS_COLLECTION_LOT_FIELDS],
  ['electronic_toy', 'vintage_toys_electronic_toy', VINTAGE_TOYS_ELECTRONIC_TOY_FIELDS],
  ['lego', 'vintage_toys_lego', VINTAGE_TOYS_LEGO_FIELDS],
  ['model_kit', 'vintage_toys_model___kit', VINTAGE_TOYS_MODEL_KIT_FIELDS],
  ['playset', 'vintage_toys_playset', VINTAGE_TOYS_PLAYSET_FIELDS],
  ['plush_toy', 'vintage_toys_plush___stuffed_toy', VINTAGE_TOYS_PLUSH_STUFFED_TOY_FIELDS],
  ['vehicle', 'vintage_toys_vehicle', VINTAGE_TOYS_VEHICLE_FIELDS],
] as const;

describe('Vintage Toys Model / Item Number recommended field', () => {
  it.each(vintageToyTypes)('is present and correctly defined for %s', (_itemType, layoutKey, fields) => {
    const field = fields.find(candidate => candidate.name === 'modelNumber');
    const layout = ITEM_TYPE_LAYOUTS[layoutKey];

    expect(field).toMatchObject({
      name: 'modelNumber',
      label: 'Model / Item Number',
      inputType: 'text',
      requirement: 'recommended',
    });
    expect(layout.sections.recommended.fieldLayout.modelNumber).toMatchObject({
      colSpan: 'half',
    });
  });
});
