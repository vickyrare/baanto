export type SellerApplicationStatus = "pending" | "approved";
export type SellerApplication = {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  location: string;
  status: SellerApplicationStatus;
  createdAtLabel: string;
};
