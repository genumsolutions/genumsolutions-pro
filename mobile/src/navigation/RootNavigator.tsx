// =====================================================================
// RootNavigator - native navigation tree:
//   RootStack
//     ├─ Main      (swipeable pager: Home / Shop / Cart / Account)
//     └─ ProductDetail, Checkout, OrderSuccess, Services, Projects,
//        Contact, About, Tools
// =====================================================================
import { createNativeStackNavigator } from "@react-navigation/native-stack";

import { HomeScreen } from "../screens/HomeScreen";
import { ShopScreen } from "../screens/ShopScreen";
import { CartScreen } from "../screens/CartScreen";
import { AdminScreen } from "../screens/AdminScreen";
import { AdminUserDetailScreen } from "../screens/AdminUserDetailScreen";
import { AccountScreen } from "../screens/AccountScreen";
import { MenuScreen } from "../screens/MenuScreen";
import { MainTabPager } from "./MainTabPager";
import { ProductDetailScreen } from "../screens/ProductDetailScreen";
import { CheckoutScreen } from "../screens/CheckoutScreen";
import { OrderSuccessScreen } from "../screens/OrderSuccessScreen";
import { ServicesScreen } from "../screens/ServicesScreen";
import { ProjectsScreen } from "../screens/ProjectsScreen";
import { ContactScreen } from "../screens/ContactScreen";
import { AboutScreen } from "../screens/AboutScreen";
import { ToolsScreen } from "../screens/ToolsScreen";
import { RemoteControlScreen } from "../screens/RemoteControlScreen";
import { DeviceSetupScreen } from "../screens/DeviceSetupScreen";
import { DeviceConnectionScreen } from "../screens/DeviceConnectionScreen";
import { UserPreferencesScreen } from "../screens/UserPreferencesScreen";
import { UserRobotProfileScreen } from "../screens/UserRobotProfileScreen";
import { UserDeviceDetailScreen } from "../screens/UserDeviceDetailScreen";
import { UpdateScreen } from "../screens/UpdateScreen";
import { JournalScreen } from "../screens/JournalScreen";
import { LearningScreen } from "../screens/LearningScreen";
import { PrintingScreen } from "../screens/PrintingScreen";
import { OpenToolsScreen } from "../screens/OpenToolsScreen";
import { LegalScreen } from "../screens/LegalScreen";
import { FloatingRemoteButton } from "../components/FloatingRemoteButton";
import { withErrorBoundary } from "../components/withErrorBoundary";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { useNavigation } from "@react-navigation/native";
import type { RootStackParamList } from "./types";

// Each screen gets its own error boundary so a crash in one screen shows a
// friendly fallback instead of killing the whole app. Defined at module scope
// so component identity is stable across renders.
const MainTabsSafe = withErrorBoundary(MainTabs, "Main");
const HomeScreenSafe = withErrorBoundary(HomeScreen, "Home");
const ShopScreenSafe = withErrorBoundary(ShopScreen, "Shop");
const CartScreenSafe = withErrorBoundary(CartScreen, "Cart");
const MenuScreenSafe = withErrorBoundary(MenuScreen, "Menu");
const AccountScreenSafe = withErrorBoundary(AccountScreen, "Account");
const ProductDetailScreenSafe = withErrorBoundary(
  ProductDetailScreen,
  "ProductDetail",
);
const CheckoutScreenSafe = withErrorBoundary(CheckoutScreen, "Checkout");
const OrderSuccessScreenSafe = withErrorBoundary(
  OrderSuccessScreen,
  "OrderSuccess",
);
const ServicesScreenSafe = withErrorBoundary(ServicesScreen, "Services");
const ProjectsScreenSafe = withErrorBoundary(ProjectsScreen, "Projects");
const ContactScreenSafe = withErrorBoundary(ContactScreen, "Contact");
const AboutScreenSafe = withErrorBoundary(AboutScreen, "About");
const ToolsScreenSafe = withErrorBoundary(ToolsScreen, "Tools");
const RemoteControlScreenSafe = withErrorBoundary(
  RemoteControlScreen,
  "RemoteControl",
);
// U-49 (2026-09-28): the connection wizard — every link method gets a row
// (BT SPP built; BLE / ESP remote / own-AP / STA placeholders), then hands
// off to the per-kind connection screen.
const DeviceSetupScreenSafe = withErrorBoundary(
  DeviceSetupScreen,
  "DeviceSetup",
);
const DeviceConnectionScreenSafe = withErrorBoundary(
  DeviceConnectionScreen,
  "DeviceConnection",
);
const AdminScreenSafe = withErrorBoundary(AdminScreen, "Admin");
const AdminUserDetailScreenSafe = withErrorBoundary(
  AdminUserDetailScreen,
  "AdminUserDetail",
);
const JournalScreenSafe = withErrorBoundary(JournalScreen, "Journal");
const LearningScreenSafe = withErrorBoundary(LearningScreen, "Learning");
const PrintingScreenSafe = withErrorBoundary(PrintingScreen, "Printing");
const OpenToolsScreenSafe = withErrorBoundary(OpenToolsScreen, "OpenTools");
const LegalScreenSafe = withErrorBoundary(LegalScreen, "Legal");
const UserPreferencesScreenSafe = withErrorBoundary(
  UserPreferencesScreen,
  "UserPreferences",
);
const UserRobotProfileScreenSafe = withErrorBoundary(
  UserRobotProfileScreen,
  "UserRobotProfile",
);
const UserDeviceDetailScreenSafe = withErrorBoundary(
  UserDeviceDetailScreen,
  "UserDeviceDetail",
);

// Wrapper to adapt UpdateScreen (modal with visible/onClose) to navigation screen
function UpdateScreenWrapper() {
  const navigation = useNavigation<any>();
  return <UpdateScreen visible onClose={() => navigation.goBack()} />;
}
const UpdateScreenSafe = withErrorBoundary(UpdateScreenWrapper, "Update");

const Stack = createNativeStackNavigator<RootStackParamList>();

function MainTabs() {
  return (
    <MainTabPager
      screens={{
        Home: HomeScreenSafe,
        Printing: PrintingScreenSafe,
        Shop: ShopScreenSafe,
        Menu: MenuScreenSafe,
      }}
    />
  );
}

export function RootNavigator() {
  return (
    <ErrorBoundary label="App">
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: "#ffffff" },
        }}
      >
        <Stack.Screen name="Main" component={MainTabsSafe} />
        {/* U-44 (2026-09-26, owner): Cart is no longer a bottom tab — the
            BrandHeader bag icon pushes it as a stack screen; Back returns to
            wherever the user was. */}
        <Stack.Screen
          name="Cart"
          component={CartScreenSafe}
          options={{ title: "Cart" }}
        />
        <Stack.Screen
          name="Account"
          component={AccountScreenSafe}
          options={{
            headerShown: true,
            title: "My Account",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="ProductDetail"
          component={ProductDetailScreenSafe}
          options={{
            headerShown: true,
            title: "Product",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Checkout"
          component={CheckoutScreenSafe}
          options={{
            headerShown: true,
            title: "Checkout",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="OrderSuccess"
          component={OrderSuccessScreenSafe}
          options={{ headerShown: false, gestureEnabled: false }}
        />
        <Stack.Screen
          name="Services"
          component={ServicesScreenSafe}
          options={{
            headerShown: true,
            title: "Services",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Projects"
          component={ProjectsScreenSafe}
          options={{
            headerShown: true,
            title: "Projects",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Contact"
          component={ContactScreenSafe}
          options={{
            headerShown: true,
            title: "Contact",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="About"
          component={AboutScreenSafe}
          options={{
            headerShown: true,
            title: "About",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Tools"
          component={ToolsScreenSafe}
          options={{
            headerShown: true,
            title: "Control Panel",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="RemoteControl"
          component={RemoteControlScreenSafe}
          options={{
            headerShown: false,
            title: "Remote",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="DeviceSetup"
          component={DeviceSetupScreenSafe}
          options={{
            headerShown: true,
            title: "Device setup",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="DeviceConnection"
          component={DeviceConnectionScreenSafe}
          options={{
            headerShown: true,
            title: "Connect device",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="UserPreferences"
          component={UserPreferencesScreenSafe}
          options={{
            headerShown: true,
            title: "User preferences",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="UserRobotProfile"
          component={UserRobotProfileScreenSafe}
          options={{
            headerShown: true,
            title: "Robot profile",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="UserDeviceDetail"
          component={UserDeviceDetailScreenSafe}
          options={{
            headerShown: true,
            title: "Car details",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Admin"
          component={AdminScreenSafe}
          options={{
            headerShown: true,
            title: "Admin",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="AdminUserDetail"
          component={AdminUserDetailScreenSafe}
          options={{
            headerShown: true,
            title: "User detail",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Update"
          component={UpdateScreenSafe}
          options={{
            headerShown: true,
            title: "App Update",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Journal"
          component={JournalScreenSafe}
          options={{
            headerShown: true,
            title: "Journal",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Learning"
          component={LearningScreenSafe}
          options={{
            headerShown: true,
            title: "Learning",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Printing"
          component={PrintingScreenSafe}
          options={{
            headerShown: true,
            title: "3D Printing",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="OpenTools"
          component={OpenToolsScreenSafe}
          options={{
            headerShown: true,
            title: "Open Tools",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          }}
        />
        <Stack.Screen
          name="Legal"
          component={LegalScreenSafe}
          options={({ route }) => ({
            headerShown: true,
            title:
              route.params.doc === "privacy"
                ? "Privacy Policy"
                : "Terms of Service",
            headerTintColor: "#1e3a8a",
            headerBackTitle: "Back",
          })}
        />
      </Stack.Navigator>
      <FloatingRemoteButton />
    </ErrorBoundary>
  );
}
