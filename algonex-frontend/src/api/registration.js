import apiClient from "./client";

export const registrationAPI = {
  step1(data) {
    return apiClient.post("/register/step1/", data);
  },

  requestOtp(email) {
    return apiClient.post("/register/request-otp/", { email });
  },

  verifyOtp(data) {
    return apiClient.post("/register/verify-otp/", data);
  },

  step2(data) {
    return apiClient.post("/register/step2/", data);
  },

  step3(data) {
    return apiClient.post("/register/step3/", data);
  },
};
