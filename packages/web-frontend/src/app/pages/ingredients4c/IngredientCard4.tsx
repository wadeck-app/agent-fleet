/**
 * ===========================================================================================
 * INGREDIENT CARD4 - Single Ingredient Card Component (for Carousel)
 * ===========================================================================================
 *
 * IngredientCard3 with the carousel's default fields.
 * Used by IngredientCarousel4 to render ingredients in carousel slides.
 *
 * ===========================================================================================
 */
import { IngredientCard3, type IngredientCard3Props } from '@app/pages/ingredients3/IngredientCard3';

import { INGREDIENT_CAROUSEL_FIELDS } from './IngredientCarousel4c';

export type IngredientCard4Props = IngredientCard3Props;

export function IngredientCard4({ fields = INGREDIENT_CAROUSEL_FIELDS, ...props }: IngredientCard4Props) {
	return <IngredientCard3 {...props} fields={fields} />;
}
