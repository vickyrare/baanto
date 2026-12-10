import 'package:flutter/material.dart';

class BaantoCategory {
  const BaantoCategory({required this.name, required this.icon});

  final String name;
  final IconData icon;
}

const baantoAllCategory = BaantoCategory(
  name: '',
  icon: Icons.auto_awesome_rounded,
);

const baantoGivingCategories = <BaantoCategory>[
  BaantoCategory(name: 'Books', icon: Icons.menu_book_outlined),
  BaantoCategory(name: 'Clothes', icon: Icons.checkroom_outlined),
  BaantoCategory(name: 'Electronics', icon: Icons.devices_other_outlined),
  BaantoCategory(name: 'Food', icon: Icons.restaurant_outlined),
  BaantoCategory(name: 'Furniture', icon: Icons.chair_outlined),
  BaantoCategory(name: 'Medicines', icon: Icons.medication_outlined),
  BaantoCategory(name: 'Toys', icon: Icons.toys_outlined),
];

class CategoryIconSelector extends StatelessWidget {
  const CategoryIconSelector({
    required this.categories,
    required this.selectedCategory,
    required this.onSelected,
    super.key,
  });

  final List<BaantoCategory> categories;
  final String selectedCategory;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;

    return SizedBox(
      height: 102,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: categories.length,
        separatorBuilder: (_, _) => const SizedBox(width: 14),
        itemBuilder: (context, index) {
          final category = categories[index];
          final isSelected = category.name == selectedCategory;
          final label = category.name.isEmpty ? 'All' : category.name;

          return Semantics(
            button: true,
            selected: isSelected,
            label: label,
            child: InkWell(
              borderRadius: BorderRadius.circular(40),
              onTap: () => onSelected(category.name),
              child: SizedBox(
                width: 72,
                child: Column(
                  children: [
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 160),
                      width: 62,
                      height: 62,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: isSelected
                            ? scheme.primaryContainer
                            : scheme.surfaceContainerHighest,
                        border: Border.all(
                          color: isSelected
                              ? scheme.primary
                              : scheme.outlineVariant,
                          width: isSelected ? 2 : 1,
                        ),
                      ),
                      child: Icon(
                        category.icon,
                        color: isSelected
                            ? scheme.onPrimaryContainer
                            : scheme.onSurfaceVariant,
                        size: 29,
                      ),
                    ),
                    const SizedBox(height: 7),
                    Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: isSelected ? scheme.primary : scheme.onSurface,
                        fontWeight: isSelected
                            ? FontWeight.w800
                            : FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
