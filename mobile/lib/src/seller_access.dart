import 'app_config.dart';

bool hasMobileSellerAccess(Map<String, dynamic> profile) {
  if (!AppConfig.requireSellerRole) return true;
  return profile['isAdmin'] == true || profile['isSeller'] == true;
}
